import { createElement, useCallback, useEffect, useRef, useState } from "react";
import { Room, RoomEvent, Track } from "livekit-client";
import { socket } from "../config/socket";
import toast from "react-hot-toast";

export const useWebRTC = (roomId, user, onMeetingEnded, enabled = true, getToken) => {
    const [localVideoTrack, setLocalVideoTrack] = useState(null);
    const [localAudioTrack, setLocalAudioTrack] = useState(null);
    const [localScreenShareTrack, setLocalScreenShareTrack] = useState(null);
    const [remoteUsers, setRemoteUsers] = useState([]);
    const [audioEnabled, setAudioEnabled] = useState(true);
    const [videoEnabled, setVideoEnabled] = useState(true);
    const [screenShareEnabled, setScreenShareEnabled] = useState(false);
    const [audioLocked, setAudioLocked] = useState(false);
    const [videoLocked, setVideoLocked] = useState(false);
    const [raisedHands, setRaisedHands] = useState([]);
    const [reactions, setReactions] = useState([]);

    const roomRef = useRef(null);
    const connectingRef = useRef(false);

    const refreshRemoteUsers = useCallback(() => {
        const room = roomRef.current;
        if (!room) return;

        setRemoteUsers((previous) => {
            const previousByIdentity = new Map(
                previous.map((participant) => [participant.userId, participant]),
            );

            return Array.from(room.remoteParticipants.values()).map((participant) => {
                let metadata = {};
                try {
                    metadata = JSON.parse(participant.metadata || "{}");
                } catch {
                    metadata = {};
                }

                const identityParts = participant.identity.split(":");
                const socketId = metadata.socketId || identityParts[identityParts.length - 1];
                const previousParticipant = previousByIdentity.get(metadata.userId || participant.identity);
                const cameraPublication = participant.getTrackPublication(Track.Source.Camera);
                const screenPublication = participant.getTrackPublication(Track.Source.ScreenShare);
                const microphonePublication = participant.getTrackPublication(Track.Source.Microphone);

                return {
                    socketId,
                    userId: metadata.userId || participant.identity,
                    userName: participant.name || metadata.userName || "Participant",
                    videoTrack: cameraPublication?.track || null,
                    audioTrack: microphonePublication?.track || null,
                    screenShareTrack: screenPublication?.track || null,
                    audioEnabled: previousParticipant?.audioEnabled ?? !microphonePublication?.muted,
                    videoEnabled: previousParticipant?.videoEnabled ?? !cameraPublication?.muted,
                    screenShareEnabled: Boolean(screenPublication),
                    audioLocked: previousParticipant?.audioLocked ?? false,
                    videoLocked: previousParticipant?.videoLocked ?? false,
                };
            });
        });
    }, []);

    const refreshLocalTracks = useCallback(() => {
        const room = roomRef.current;
        if (!room) return;

        const cameraPublication = room.localParticipant.getTrackPublication(Track.Source.Camera);
        const microphonePublication = room.localParticipant.getTrackPublication(Track.Source.Microphone);
        const screenPublication = room.localParticipant.getTrackPublication(Track.Source.ScreenShare);

        setLocalVideoTrack(cameraPublication?.track || null);
        setLocalAudioTrack(microphonePublication?.track || null);
        setLocalScreenShareTrack(screenPublication?.track || null);
        setScreenShareEnabled(Boolean(screenPublication));
        setAudioEnabled(room.localParticipant.isMicrophoneEnabled);
        setVideoEnabled(room.localParticipant.isCameraEnabled);
    }, []);

    useEffect(() => {
        if (!roomId || !user?.id || !enabled) return;

        let isMounted = true;
        const handlers = {};
        const reactionTimers = new Set();

        const connectToLiveKit = async ({ url, token }) => {
            if (!isMounted || !url || !token || connectingRef.current || roomRef.current) return;
            connectingRef.current = true;

            try {
                const room = new Room({
                    adaptiveStream: true,
                    dynacast: true,
                });
                roomRef.current = room;

                room.on(RoomEvent.TrackSubscribed, refreshRemoteUsers);
                room.on(RoomEvent.TrackUnsubscribed, refreshRemoteUsers);
                room.on(RoomEvent.TrackPublished, refreshRemoteUsers);
                room.on(RoomEvent.TrackUnpublished, refreshRemoteUsers);
                room.on(RoomEvent.ParticipantConnected, refreshRemoteUsers);
                room.on(RoomEvent.ParticipantDisconnected, refreshRemoteUsers);
                room.on(RoomEvent.TrackMuted, refreshRemoteUsers);
                room.on(RoomEvent.TrackUnmuted, refreshRemoteUsers);
                room.on(RoomEvent.LocalTrackPublished, refreshLocalTracks);
                room.on(RoomEvent.LocalTrackUnpublished, refreshLocalTracks);
                room.on(RoomEvent.Disconnected, () => {
                    if (isMounted) {
                        setRemoteUsers([]);
                        setLocalVideoTrack(null);
                        setLocalAudioTrack(null);
                        setLocalScreenShareTrack(null);
                        setScreenShareEnabled(false);
                    }
                });

                await room.connect(url, token);

                try {
                    await room.localParticipant.enableCameraAndMicrophone();
                } catch (error) {
                    console.error("Camera/microphone setup failed:", error);
                    try {
                        await room.localParticipant.setMicrophoneEnabled(true);
                        await room.localParticipant.setCameraEnabled(false);
                        setVideoEnabled(false);
                    } catch (audioError) {
                        console.error("Microphone fallback failed:", audioError);
                        toast.error("Could not access camera or microphone.");
                    }
                }

                refreshLocalTracks();
            } catch (error) {
                console.error("LiveKit connection error:", error);
                toast.error("Could not connect to meeting media.");
                roomRef.current = null;
            } finally {
                connectingRef.current = false;
            }
        };

        handlers.livekitToken = (payload) => {
            connectToLiveKit(payload);
        };
        socket.on("livekit-token", handlers.livekitToken);

        handlers.allUsers = (existingUsers) => {
            const existingHands = existingUsers
                .filter((existingUser) => existingUser.raisedHand)
                .map(({ socketId, userId, userName }) => ({ socketId, userId, userName }));
            setRaisedHands(existingHands);
        };
        socket.on("all-users", handlers.allUsers);

        handlers.userJoined = (newUser) => {
            toast(`${newUser.userName} joined the meeting`, { icon: "👋" });
            if (newUser.raisedHand) {
                setRaisedHands((current) => current.some((hand) => hand.socketId === newUser.socketId)
                    ? current
                    : [...current, { socketId: newUser.socketId, userId: newUser.userId, userName: newUser.userName }]);
            }
        };
        socket.on("user-joined", handlers.userJoined);

        handlers.audioToggled = ({ socketId, audioEnabled: enabledForUser, audioLocked: lockedForUser }) => {
            setRemoteUsers((current) => current.map((participant) =>
                participant.socketId === socketId
                    ? { ...participant, audioEnabled: enabledForUser, audioLocked: lockedForUser }
                    : participant));
        };
        socket.on("user-toggled-audio", handlers.audioToggled);

        handlers.videoToggled = ({ socketId, videoEnabled: enabledForUser, videoLocked: lockedForUser }) => {
            setRemoteUsers((current) => current.map((participant) =>
                participant.socketId === socketId
                    ? { ...participant, videoEnabled: enabledForUser, videoLocked: lockedForUser }
                    : participant));
        };
        socket.on("user-toggled-video", handlers.videoToggled);

        handlers.userLeft = ({ user: leftUser }) => {
            if (leftUser) toast(`${leftUser.userName} left the meeting`);
        };
        socket.on("user-left", handlers.userLeft);

        handlers.handRaised = ({ socketId, userId, userName, raised }) => {
            if (raised) {
                toast.custom((toastItem) => createElement(
                    "div",
                    {
                        role: "status",
                        "aria-live": "polite",
                        className: `flex min-w-72 items-center gap-3 rounded-xl border border-white/10 bg-slate-900/95 px-4 py-3 text-white shadow-2xl ${toastItem.visible ? "animate-in fade-in slide-in-from-top-2" : "opacity-0"}`,
                    },
                    createElement("span", { className: "text-xl", "aria-hidden": true }, String.fromCodePoint(0x1f44b)),
                    createElement("div", { className: "min-w-0 flex-1" },
                        createElement("p", { className: "truncate text-sm font-semibold" }, userName || "A participant"),
                        createElement("p", { className: "text-xs text-slate-300" }, "raised their hand")),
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
                    ? current
                    : [...current, { socketId, userId, userName }])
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

        handlers.moderationApplied = async ({ action }) => {
            if (action === "mute-audio") {
                setAudioLocked(true);
                await roomRef.current?.localParticipant.setMicrophoneEnabled(false);
                setAudioEnabled(false);
                toast("The host muted your microphone.");
            } else if (action === "disable-video") {
                setVideoLocked(true);
                await roomRef.current?.localParticipant.setCameraEnabled(false);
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

        handlers.meetingEnded = ({ message }) => {
            toast.error(message || "This meeting has ended");
            onMeetingEnded?.(message);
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
            audioEnabled: roomRef.current?.localParticipant.isMicrophoneEnabled ?? true,
            videoEnabled: roomRef.current?.localParticipant.isCameraEnabled ?? true,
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

        return () => {
            isMounted = false;
            roomRef.current?.disconnect();
            roomRef.current = null;
            connectingRef.current = false;
            reactionTimers.forEach(clearTimeout);
            reactionTimers.clear();
            setRaisedHands([]);
            setReactions([]);

            socket.off("livekit-token", handlers.livekitToken);
            socket.off("all-users", handlers.allUsers);
            socket.off("user-joined", handlers.userJoined);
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
    }, [roomId, user?.id, enabled, getToken, onMeetingEnded, refreshLocalTracks, refreshRemoteUsers]);

    const toggleAudio = async () => {
        if (audioLocked) return;
        const nextState = !audioEnabled;
        await roomRef.current?.localParticipant.setMicrophoneEnabled(nextState);
        setAudioEnabled(nextState);
        socket.emit("toggle-audio", { roomId, audioEnabled: nextState });
    };

    const toggleVideo = async () => {
        if (videoLocked) return;
        const nextState = !videoEnabled;
        await roomRef.current?.localParticipant.setCameraEnabled(nextState);
        setVideoEnabled(nextState);
        socket.emit("toggle-video", { roomId, videoEnabled: nextState });
    };

    const toggleScreenShare = async () => {
        if (!roomRef.current) {
            toast.error("Meeting media is not ready yet.");
            return;
        }

        try {
            await roomRef.current.localParticipant.setScreenShareEnabled(!screenShareEnabled);
            refreshLocalTracks();
        } catch (error) {
            console.error("Screen sharing error:", error);
            if (error?.name !== "NotAllowedError") {
                toast.error("Could not start screen sharing.");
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

    const endMeeting = useCallback(() => {
        if (roomId) socket.emit("end-meeting", { roomId });
    }, [roomId]);

    return {
        localStream: null,
        localVideoTrack,
        localAudioTrack,
        localScreenShareTrack,
        remoteUsers,
        audioEnabled,
        videoEnabled,
        screenShareEnabled,
        audioLocked,
        videoLocked,
        raisedHands,
        reactions,
        toggleRaisedHand,
        sendReaction,
        moderateParticipant,
        toggleAudio,
        toggleVideo,
        toggleScreenShare,
        endMeeting,
    };
};
