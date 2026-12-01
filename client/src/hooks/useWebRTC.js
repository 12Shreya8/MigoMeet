import { createElement, useState, useEffect, useRef, useCallback } from "react";
import { socket } from "../config/socket";
import toast from "react-hot-toast";

const ICE_SERVERS = {
    iceServers: [
        { urls: "stun:stun.l.google.com:19302" },
        { urls: "stun:stun1.l.google.com:19302" },
        { urls: "stun:stun2.l.google.com:19302" },
    ],
};

export const useWebRTC = (roomId, user, onMeetingEnded, enabled = true, getToken) => {
    const [localStream, setLocalStream] = useState(null);
    const [remoteUsers, setRemoteUsers] = useState([]); // Array of { socketId, userId, userName, stream, audioEnabled, videoEnabled }
    const [audioEnabled, setAudioEnabled] = useState(true);
    const [videoEnabled, setVideoEnabled] = useState(true);
    const [audioLocked, setAudioLocked] = useState(false);
    const [videoLocked, setVideoLocked] = useState(false);
    const [raisedHands, setRaisedHands] = useState([]);
    const [reactions, setReactions] = useState([]);

    const peersRef = useRef(new Map()); // socketId -> RTCPeerConnection
    const localStreamRef = useRef(null);

    // Initialize local media stream
    const initLocalStream = useCallback(async () => {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                video: true,
                audio: true,
            });
            localStreamRef.current = stream;
            setLocalStream(stream);
            return stream;
        } catch (error) {
            toast.error("Could not access camera/microphone");
            console.error("Media devices access error:", error);
            // Fallback: try audio only
            try {
                const audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
                localStreamRef.current = audioStream;
                setLocalStream(audioStream);
                setVideoEnabled(false);
                return audioStream;
            } catch (err) {
                console.error("Audio-only fallback error:", err);
                return null;
            }
        }
    }, []);

    // Create RTCPeerConnection for a target socket
    const createPeerConnection = useCallback((targetSocketId, targetUser) => {
        if (peersRef.current.has(targetSocketId)) {
            return peersRef.current.get(targetSocketId);
        }

        const peer = new RTCPeerConnection(ICE_SERVERS);

        // Add local tracks to peer connection
        if (localStreamRef.current) {
            localStreamRef.current.getTracks().forEach((track) => {
                peer.addTrack(track, localStreamRef.current);
            });
        }

        // Handle ICE candidates
        peer.onicecandidate = (event) => {
            if (event.candidate) {
                socket.emit("ice-candidate", {
                    targetSocketId,
                    senderSocketId: socket.id,
                    candidate: event.candidate,
                });
            }
        };

        // Handle incoming remote stream tracks
        peer.ontrack = (event) => {
            const remoteStream = event.streams[0];
            setRemoteUsers((prev) => {
                const existingIndex = prev.findIndex((u) => u.socketId === targetSocketId);
                if (existingIndex > -1) {
                    const updated = [...prev];
                    updated[existingIndex] = {
                        ...updated[existingIndex],
                        stream: remoteStream,
                    };
                    return updated;
                } else {
                    return [
                        ...prev,
                        {
                            socketId: targetSocketId,
                            userId: targetUser?.userId,
                            userName: targetUser?.userName || "Participant",
                            stream: remoteStream,
                            audioEnabled: targetUser?.audioEnabled ?? true,
                            videoEnabled: targetUser?.videoEnabled ?? true,
                            audioLocked: targetUser?.audioLocked ?? false,
                            videoLocked: targetUser?.videoLocked ?? false,
                        },
                    ];
                }
            });
        };

        peersRef.current.set(targetSocketId, peer);
        return peer;
    }, []);

    // Main WebRTC & Socket signaling setup effect
    useEffect(() => {
        if (!roomId || !user?.id || !enabled) return;

        let isMounted = true;
        let sessionStream = null;
        const peers = peersRef.current;
        const handlers = {};
        const reactionTimers = new Set();

        const startSession = async () => {
            if (typeof getToken !== "function") {
                toast.error("Could not verify your session for this meeting.");
                return;
            }

            const stream = await initLocalStream();

            if (!isMounted) {
                stream?.getTracks().forEach((track) => track.stop());
                return;
            }
            sessionStream = stream;

            // 1. Receive all existing users in room
            handlers.allUsers = (existingUsers) => {
                const existingHands = existingUsers.filter((existingUser) => existingUser.raisedHand)
                    .map(({ socketId, userId, userName }) => ({ socketId, userId, userName }));
                setRaisedHands(existingHands);
                existingUsers.forEach((existingUser) => {
                    const peer = createPeerConnection(existingUser.socketId, existingUser);

                    // Create offer to existing user
                    peer.createOffer()
                        .then((offer) => peer.setLocalDescription(offer))
                        .then(() => {
                            socket.emit("offer", {
                                targetSocketId: existingUser.socketId,
                                callerSocketId: socket.id,
                                sdp: peer.localDescription,
                            });
                        })
                        .catch((err) => console.error("Error creating offer:", err));
                });
            };
            socket.on("all-users", handlers.allUsers);

            // 2. Someone new joined -> add to state
            handlers.userJoined = (newUser) => {
                toast(`${newUser.userName} joined the meeting`, { icon: "👋" });
                createPeerConnection(newUser.socketId, newUser);
                if (newUser.raisedHand) {
                    setRaisedHands((current) => current.some((hand) => hand.socketId === newUser.socketId)
                        ? current : [...current, { socketId: newUser.socketId, userId: newUser.userId, userName: newUser.userName }]);
                }
            };
            socket.on("user-joined", handlers.userJoined);

            // 3. Receive offer from caller
            handlers.offer = async ({ callerSocketId, sdp, callerUser }) => {
                const peer = createPeerConnection(callerSocketId, callerUser);
                try {
                    await peer.setRemoteDescription(new RTCSessionDescription(sdp));
                    const answer = await peer.createAnswer();
                    await peer.setLocalDescription(answer);

                    socket.emit("answer", {
                        targetSocketId: callerSocketId,
                        responderSocketId: socket.id,
                        sdp: peer.localDescription,
                    });
                } catch (err) {
                    console.error("Error handling offer:", err);
                }
            };
            socket.on("offer", handlers.offer);

            // 4. Receive answer from responder
            handlers.answer = async ({ responderSocketId, sdp }) => {
                const peer = peersRef.current.get(responderSocketId);
                if (peer) {
                    try {
                        await peer.setRemoteDescription(new RTCSessionDescription(sdp));
                    } catch (err) {
                        console.error("Error setting remote description from answer:", err);
                    }
                }
            };
            socket.on("answer", handlers.answer);

            // 5. Receive ICE candidate
            handlers.iceCandidate = async ({ senderSocketId, candidate }) => {
                const peer = peersRef.current.get(senderSocketId);
                if (peer && candidate) {
                    try {
                        await peer.addIceCandidate(new RTCIceCandidate(candidate));
                    } catch (err) {
                        console.error("Error adding ICE candidate:", err);
                    }
                }
            };
            socket.on("ice-candidate", handlers.iceCandidate);

            // 6. Handle peer audio toggle
            handlers.audioToggled = ({ socketId, audioEnabled, audioLocked }) => {
                setRemoteUsers((prev) => prev.map((u) => (u.socketId === socketId ? { ...u, audioEnabled, audioLocked } : u)));
            };
            socket.on("user-toggled-audio", handlers.audioToggled);

            // 7. Handle peer video toggle
            handlers.videoToggled = ({ socketId, videoEnabled, videoLocked }) => {
                setRemoteUsers((prev) => prev.map((u) => (u.socketId === socketId ? { ...u, videoEnabled, videoLocked } : u)));
            };
            socket.on("user-toggled-video", handlers.videoToggled);

            // 8. Handle peer left
            handlers.userLeft = ({ socketId, user: leftUser }) => {
                if (leftUser) {
                    toast(`${leftUser.userName} left the meeting`);
                }
                const peer = peersRef.current.get(socketId);
                if (peer) {
                    peer.close();
                    peersRef.current.delete(socketId);
                }
                setRemoteUsers((prev) => prev.filter((u) => u.socketId !== socketId));
            };
            socket.on("user-left", handlers.userLeft);

            handlers.handRaised = ({ socketId, userId, userName, raised }) => {
                if (raised) {
                    toast.custom((toastItem) => createElement(
                        "div",
                        {
                            role: "status",
                            "aria-live": "polite",
                            className: `flex min-w-72 items-center gap-3 rounded-xl border border-white/10 bg-slate-900/95 px-4 py-3 text-white shadow-2xl transition-all ${toastItem.visible ? "animate-in fade-in slide-in-from-top-2" : "opacity-0"}`,
                        },
                        createElement("span", { className: "text-xl", "aria-hidden": true }, String.fromCodePoint(0x1f44b)),
                        createElement(
                            "div",
                            { className: "min-w-0 flex-1" },
                            createElement("p", { className: "truncate text-sm font-semibold" }, userName || "A participant"),
                            createElement("p", { className: "text-xs text-slate-300" }, "raised their hand"),
                        ),
                        createElement("button", {
                            type: "button",
                            onClick: () => toast.dismiss(toastItem.id),
                            "aria-label": "Dismiss hand raise notification",
                            className: "rounded-md px-2 py-1 text-slate-300 hover:bg-white/10 hover:text-white",
                        }, String.fromCodePoint(0x00d7)),
                    ), { duration: 5000, position: "top-center" });
                }
                setRaisedHands((current) => raised
                    ? (current.some((hand) => hand.socketId === socketId)
                        ? current : [...current, { socketId, userId, userName }])
                    : current.filter((hand) => hand.socketId !== socketId));
            };
            socket.on("hand-raised", handlers.handRaised);

            handlers.meetingReaction = (reaction) => {
                const id = `${reaction.socketId}-${reaction.createdAt}`;
                setReactions((current) => [...current, { ...reaction, id }]);
                const timer = setTimeout(() => {
                    setReactions((current) => current.filter((item) => item.id !== id));
                    reactionTimers.delete(timer);
                }, 4000);
                reactionTimers.add(timer);
            };
            socket.on("meeting-reaction", handlers.meetingReaction);

            handlers.moderationApplied = ({ action }) => {
                if (action === "mute-audio") {
                    setAudioLocked(true);
                    localStreamRef.current?.getAudioTracks().forEach((track) => { track.enabled = false; });
                    setAudioEnabled(false);
                    toast("The host muted your microphone.");
                } else if (action === "disable-video") {
                    setVideoLocked(true);
                    localStreamRef.current?.getVideoTracks().forEach((track) => { track.enabled = false; });
                    setVideoEnabled(false);
                    toast("The host turned off your camera.");
                } else if (action === "allow-audio") {
                    setAudioLocked(false);
                    toast("The host allowed you to turn on your microphone.");
                } else if (action === "allow-video") {
                    setVideoLocked(false);
                    toast("The host allowed you to turn on your camera.");
                }
            };
            socket.on("moderation-applied", handlers.moderationApplied);

            handlers.participantRemoved = ({ message }) => {
                toast.error(message || "You were removed from this meeting.");
                onMeetingEnded?.(message);
            };
            socket.on("participant-removed", handlers.participantRemoved);

            // 9. Handle meeting ended by host
            handlers.meetingEnded = ({ message }) => {
                toast.error(message || "This meeting has ended");
                if (onMeetingEnded) {
                    onMeetingEnded(message);
                }
            };
            socket.on("meeting-ended", handlers.meetingEnded);

            handlers.meetingActionError = ({ message }) => {
                toast.error(message || "This meeting action could not be completed.");
            };
            socket.on("meeting-action-error", handlers.meetingActionError);
            handlers.connectError = (error) => {
                toast.error(error.message === "Authentication failed" || error.message === "Authentication required"
                    ? "Your session could not be verified. Please sign in again."
                    : "Could not connect to the meeting. Please try again.");
            };
            socket.on("connect_error", handlers.connectError);

            handlers.joinRoom = () => socket.emit("join-room", {
                roomId,
                audioEnabled: Boolean(stream?.getAudioTracks().some((track) => track.enabled)),
                videoEnabled: Boolean(stream?.getVideoTracks().some((track) => track.enabled)),
            });
            socket.on("connect", handlers.joinRoom);
            socket.auth = (callback) => {
                getToken()
                    .then((token) => callback({ token }))
                    .catch(() => callback({}));
            };
            if (socket.connected) {
                handlers.joinRoom();
            } else {
                socket.connect();
            }
        };

        startSession().catch((error) => {
            console.error("Error starting meeting session:", error);
            if (isMounted) toast.error("Could not start the meeting. Please try again.");
        });

        // Cleanup on leave/unmount
        return () => {
            isMounted = false;

            // Stop local tracks
            sessionStream?.getTracks().forEach((track) => track.stop());

            // Close all peer connections
            peers.forEach((peer) => peer.close());
            peers.clear();
            reactionTimers.forEach(clearTimeout);
            reactionTimers.clear();
            setRaisedHands([]);
            setReactions([]);

            // Off socket listeners
            socket.off("all-users", handlers.allUsers);
            socket.off("user-joined", handlers.userJoined);
            socket.off("offer", handlers.offer);
            socket.off("answer", handlers.answer);
            socket.off("ice-candidate", handlers.iceCandidate);
            socket.off("user-toggled-audio", handlers.audioToggled);
            socket.off("user-toggled-video", handlers.videoToggled);
            socket.off("user-left", handlers.userLeft);
            socket.off("hand-raised", handlers.handRaised);
            socket.off("meeting-reaction", handlers.meetingReaction);
            socket.off("moderation-applied", handlers.moderationApplied);
            socket.off("participant-removed", handlers.participantRemoved);
            socket.off("meeting-ended", handlers.meetingEnded);
            socket.off("meeting-action-error", handlers.meetingActionError);
            socket.off("connect_error", handlers.connectError);
            socket.off("connect", handlers.joinRoom);

            socket.disconnect();
            socket.auth = {};
        };
    }, [roomId, user?.id, enabled, createPeerConnection, initLocalStream, onMeetingEnded, getToken]);

    // Toggle local mic
    const toggleAudio = () => {
        if (audioLocked) return;
        if (localStreamRef.current) {
            const audioTrack = localStreamRef.current.getAudioTracks()[0];
            if (audioTrack) {
                const newState = !audioEnabled;
                audioTrack.enabled = newState;
                setAudioEnabled(newState);
                socket.emit("toggle-audio", { roomId, audioEnabled: newState });
            }
        }
    };

    // Toggle local camera
    const toggleVideo = () => {
        if (videoLocked) return;
        if (localStreamRef.current) {
            const videoTrack = localStreamRef.current.getVideoTracks()[0];
            if (videoTrack) {
                const newState = !videoEnabled;
                videoTrack.enabled = newState;
                setVideoEnabled(newState);
                socket.emit("toggle-video", { roomId, videoEnabled: newState });
            }
        }
    };

    const toggleRaisedHand = () => {
        socket.emit("raise-hand", {
            roomId,
            raised: !raisedHands.some((hand) => hand.socketId === socket.id),
        });
    };

    const sendReaction = (emoji) => socket.emit("send-reaction", { roomId, emoji });
    const moderateParticipant = (targetSocketId, action) => {
        socket.emit("moderate-participant", { roomId, targetSocketId, action });
    };

    // End meeting for everyone (Host action)
    const endMeeting = useCallback(() => {
        if (roomId) {
            socket.emit("end-meeting", { roomId });
        }
    }, [roomId]);

    return {
        localStream,
        remoteUsers,
        audioEnabled,
        videoEnabled,
        audioLocked,
        videoLocked,
        raisedHands,
        reactions,
        toggleRaisedHand,
        sendReaction,
        moderateParticipant,
        toggleAudio,
        toggleVideo,
        endMeeting,
    };
};
