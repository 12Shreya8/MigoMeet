import { clerkClient, verifyToken } from "@clerk/express";
import { sql } from "./config/db.js";
import { upsertUser } from "./services/userSync.js";
import { AccessToken } from "livekit-server-sdk";

// Socket.IO room state: room ID -> Map<socket ID, participant>.
const rooms = new Map();
const removedParticipants = new Map();
const meetingIdPattern = /^[a-z]{3}(?:-[a-z]{3}){2}$/;
const meetingReactions = new Set([String.fromCodePoint(0x1f44d), String.fromCodePoint(0x2764, 0xfe0f), String.fromCodePoint(0x1f602), String.fromCodePoint(0x1f44f), String.fromCodePoint(0x1f389)]);

const getClerkUser = async (userId) => {
    const existingUsers = await sql`SELECT id, name FROM users WHERE id = ${userId}`;
    if (existingUsers.length > 0) return existingUsers[0];

    // A webhook can arrive after a participant's first meeting request.
    const clerkUser = await clerkClient.users.getUser(userId);
    await upsertUser({
        id: clerkUser.id,
        name: [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(" ") || clerkUser.username || "User",
        email: clerkUser.primaryEmailAddress?.emailAddress,
        image: clerkUser.imageUrl,
    });
    return { id: clerkUser.id, name: [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(" ") || clerkUser.username || "User" };
};

export function setupSocketIO(io, { allowedOrigins = [] } = {}) {
    io.use(async (socket, next) => {
        try {
            const token = socket.handshake.auth?.token;
            if (typeof token !== "string" || !process.env.CLERK_SECRET_KEY) {
                return next(new Error("Authentication required"));
            }

            const options = { secretKey: process.env.CLERK_SECRET_KEY };
            if (allowedOrigins.length > 0) options.authorizedParties = allowedOrigins;
            const claims = await verifyToken(token, options);
            if (typeof claims.sub !== "string" || !claims.sub) {
                return next(new Error("Authentication required"));
            }

            socket.data.userId = claims.sub;
            return next();
        } catch {
            return next(new Error("Authentication failed"));
        }
    });

    io.on("connection", (socket) => {
        let currentRoomId = null;
        let currentUser = null;

        const isJoined = () => Boolean(
            currentRoomId && currentUser && rooms.get(currentRoomId)?.has(socket.id),
        );
        const isRoomPeer = (targetSocketId) => Boolean(
            isJoined() && typeof targetSocketId === "string" &&
            io.sockets.adapter.rooms.get(currentRoomId)?.has(targetSocketId),
        );
        const loadMessageReactions = async (meetingDbId) => {
            const rows = await sql`
                SELECT mmr.message_id, mmr.emoji, COUNT(*)::int AS count,
                    ARRAY_AGG(mmr.user_id) AS user_ids
                FROM meeting_message_reactions mmr
                JOIN meeting_messages mm ON mm.id = mmr.message_id
                WHERE mm.meeting_id = ${meetingDbId}
                GROUP BY mmr.message_id, mmr.emoji
            `;
            return rows.reduce((grouped, row) => {
                const messageId = String(row.message_id);
                grouped[messageId] ||= [];
                grouped[messageId].push({
                    emoji: row.emoji,
                    count: Number(row.count),
                    userIds: row.user_ids,
                });
                return grouped;
            }, {});
        };

        socket.on("join-room", async ({ roomId, audioEnabled = true, videoEnabled = true } = {}) => {
            try {
                if (!meetingIdPattern.test(roomId || "")) {
                    socket.emit("meeting-ended", { message: "Invalid meeting ID." });
                    return;
                }
                if (socket.data.removedFromMeeting) {
                    socket.emit("meeting-ended", { message: "You were removed from this meeting." });
                    return;
                }
                if (currentRoomId) {
                    if (currentRoomId === roomId && isJoined()) return;
                    socket.emit("meeting-ended", { message: "This connection has already joined a meeting." });
                    return;
                }

                const meetings = await sql`SELECT id, host_id, status FROM meetings WHERE meeting_id = ${roomId}`;
                if (meetings.length === 0) {
                    socket.emit("meeting-ended", { message: "Meeting not found." });
                    return;
                }
                const meeting = meetings[0];
                if (meeting.status === "ended") {
                    socket.emit("meeting-ended", { message: "This meeting has already ended." });
                    return;
                }
                if (removedParticipants.get(roomId)?.has(socket.data.userId)) {
                    socket.emit("meeting-ended", { message: "The meeting host removed you from this meeting." });
                    return;
                }

                const authenticatedUser = await getClerkUser(socket.data.userId);
                const roomParticipants = rooms.get(roomId) || new Map();
                const hosts = await sql`SELECT plan FROM users WHERE id = ${meeting.host_id}`;
                const hostPlan = hosts[0]?.plan || "free";
                const maxParticipants = hostPlan === "premium" ? 100 : 10;

                if (roomParticipants.size >= maxParticipants) {
                    socket.emit("meeting-ended", {
                        message: `Meeting capacity limit reached (max ${maxParticipants} participants for ${hostPlan.toUpperCase()} plan).`,
                    });
                    return;
                }
                if (!process.env.LIVEKIT_URL || !process.env.LIVEKIT_API_KEY || !process.env.LIVEKIT_API_SECRET) {
                    socket.emit("meeting-action-error", {
                        message: "Add LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET to server/.env, then restart the server.",
                    });
                    return;
                }

                const existingUsers = Array.from(roomParticipants.values());
                const participantRows = await sql`
                    SELECT id FROM meeting_participants
                    WHERE meeting_id = ${meeting.id} AND user_id = ${socket.data.userId}
                    LIMIT 1
                `;
                if (participantRows.length === 0) {
                    await sql`
                        INSERT INTO meeting_participants (meeting_id, user_id, name, joined_at)
                        VALUES (${meeting.id}, ${socket.data.userId}, ${authenticatedUser.name || "User"}, NOW())
                    `;
                }

                currentUser = {
                    socketId: socket.id,
                    userId: socket.data.userId,
                    userName: authenticatedUser.name || "User",
                    isHost: meeting.host_id === socket.data.userId,
                    audioEnabled: audioEnabled === true,
                    videoEnabled: videoEnabled === true,
                    audioLocked: false,
                    videoLocked: false,
                };

                await socket.join(roomId);
                roomParticipants.set(socket.id, currentUser);
                rooms.set(roomId, roomParticipants);
                currentRoomId = roomId;

                socket.emit("all-users", existingUsers);
                const history = await sql`
                    SELECT id, sender_id, sender_name, text, timestamp
                    FROM meeting_messages
                    WHERE meeting_id = ${meeting.id}
                    ORDER BY timestamp ASC
                `;
                const reactionsByMessage = await loadMessageReactions(meeting.id);
                socket.emit("chat-history", history.map((message) => ({
                    id: String(message.id),
                    text: message.text,
                    senderName: message.sender_name,
                    senderId: message.sender_id,
                    time: new Date(message.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
                    reactions: reactionsByMessage[String(message.id)] || [],
                })));
                socket.to(roomId).emit("user-joined", currentUser);

                const liveKitToken = new AccessToken(process.env.LIVEKIT_API_KEY, process.env.LIVEKIT_API_SECRET, {
                    identity: `${socket.data.userId}:${socket.id}`,
                    name: currentUser.userName,
                    metadata: JSON.stringify({ userId: currentUser.userId, socketId: socket.id }),
                    ttl: "10m",
                });
                liveKitToken.addGrant({
                    roomJoin: true,
                    room: roomId,
                    canPublish: true,
                    canSubscribe: true,
                    canPublishData: false,
                });
                socket.emit("livekit-token", { url: process.env.LIVEKIT_URL, token: await liveKitToken.toJwt() });
            } catch (error) {
                console.error("Error joining room in socket:", error);
                socket.emit("meeting-ended", { message: "Failed to join room." });
            }
        });

        socket.on("toggle-audio", ({ roomId, audioEnabled } = {}) => {
            if (!isJoined() || roomId !== currentRoomId || typeof audioEnabled !== "boolean") return;
            if (currentUser.audioLocked && audioEnabled) {
                socket.emit("moderation-applied", { action: "mute-audio" });
                socket.to(currentRoomId).emit("user-toggled-audio", { socketId: socket.id, audioEnabled: false, audioLocked: true });
                return;
            }
            currentUser.audioEnabled = audioEnabled;
            rooms.get(currentRoomId).set(socket.id, currentUser);
            socket.to(currentRoomId).emit("user-toggled-audio", { socketId: socket.id, audioEnabled, audioLocked: currentUser.audioLocked });
        });

        socket.on("toggle-video", ({ roomId, videoEnabled } = {}) => {
            if (!isJoined() || roomId !== currentRoomId || typeof videoEnabled !== "boolean") return;
            if (currentUser.videoLocked && videoEnabled) {
                socket.emit("moderation-applied", { action: "disable-video" });
                socket.to(currentRoomId).emit("user-toggled-video", { socketId: socket.id, videoEnabled: false, videoLocked: true });
                return;
            }
            currentUser.videoEnabled = videoEnabled;
            rooms.get(currentRoomId).set(socket.id, currentUser);
            socket.to(currentRoomId).emit("user-toggled-video", { socketId: socket.id, videoEnabled, videoLocked: currentUser.videoLocked });
        });

        socket.on("raise-hand", ({ roomId, raised } = {}) => {
            if (!isJoined() || roomId !== currentRoomId || typeof raised !== "boolean") return;
            if (currentUser.raisedHand === raised) return;
            currentUser.raisedHand = raised;
            rooms.get(currentRoomId).set(socket.id, currentUser);
            io.to(currentRoomId).emit("hand-raised", {
                socketId: socket.id,
                userId: currentUser.userId,
                userName: currentUser.userName,
                raised,
            });
        });

        socket.on("moderate-participant", async ({ roomId, targetSocketId, action } = {}) => {
            if (!isJoined() || roomId !== currentRoomId || !currentUser.isHost) {
                socket.emit("meeting-action-error", { message: "Only the meeting host can moderate participants." });
                return;
            }
            if (!["mute-audio", "disable-video", "allow-audio", "allow-video", "remove-participant"].includes(action) ||
                !isRoomPeer(targetSocketId) || targetSocketId === socket.id) return;

            const target = io.sockets.sockets.get(targetSocketId);
            const participant = rooms.get(currentRoomId)?.get(targetSocketId);
            if (!target || !participant) return;

            if (action === "remove-participant") {
                target.data.removedFromMeeting = true;
                const removedUserIds = removedParticipants.get(currentRoomId) || new Set();
                removedUserIds.add(participant.userId);
                removedParticipants.set(currentRoomId, removedUserIds);
                target.emit("participant-removed", { message: "The host removed you from this meeting." });
                await target.leave(currentRoomId);
                rooms.get(currentRoomId).delete(targetSocketId);
                socket.to(currentRoomId).emit("user-left", { socketId: targetSocketId, user: participant });
                return;
            }

            const isAudio = action === "mute-audio" || action === "allow-audio";
            const field = isAudio ? "audioEnabled" : "videoEnabled";
            const lockField = isAudio ? "audioLocked" : "videoLocked";
            const event = isAudio ? "user-toggled-audio" : "user-toggled-video";
            const allowed = action === "allow-audio" || action === "allow-video";
            const enabled = allowed ? participant[field] : false;
            participant[field] = enabled;
            participant[lockField] = !allowed;
            rooms.get(currentRoomId).set(targetSocketId, participant);
            target.emit("moderation-applied", { action });
            io.to(currentRoomId).emit(event, {
                socketId: targetSocketId,
                [field]: enabled,
                [lockField]: participant[lockField],
            });
        });

        socket.on("send-reaction", ({ roomId, emoji } = {}) => {
            if (!isJoined() || roomId !== currentRoomId || !meetingReactions.has(emoji)) return;
            const now = Date.now();
            if (now - (socket.data.lastReactionAt || 0) < 750) return;
            socket.data.lastReactionAt = now;
            io.to(currentRoomId).emit("meeting-reaction", {
                socketId: socket.id,
                userName: currentUser.userName,
                emoji,
                createdAt: now,
            });
        });

        socket.on("send-message", async ({ roomId, message } = {}) => {
            if (!isJoined() || roomId !== currentRoomId || typeof message?.text !== "string") return;
            const text = message.text.trim();
            if (!text || text.length > 4000) return;

            try {
                const [storedMessage] = await sql`
                    INSERT INTO meeting_messages (meeting_id, sender_id, sender_name, text, timestamp)
                    SELECT id, ${socket.data.userId}, ${currentUser.userName}, ${text}, NOW()
                    FROM meetings
                    WHERE meeting_id = ${currentRoomId} AND status = 'active'
                    RETURNING id, timestamp
                `;
                if (!storedMessage) return;

                io.to(currentRoomId).emit("receive-message", {
                    id: storedMessage.id,
                    text,
                    senderName: currentUser.userName,
                    senderId: socket.data.userId,
                    time: new Date(storedMessage.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
                    senderSocketId: socket.id,
                    reactions: [],
                });
            } catch (error) {
                console.error("Error saving chat message:", error);
                socket.emit("meeting-action-error", { message: "Message could not be sent." });
            }
        });

        socket.on("toggle-message-reaction", async ({ roomId, messageId, emoji } = {}) => {
            if (!isJoined() || roomId !== currentRoomId || !meetingReactions.has(emoji)) return;
            const now = Date.now();
            if (now - (socket.data.lastMessageReactionAt || 0) < 200) return;
            socket.data.lastMessageReactionAt = now;
            const parsedMessageId = Number(messageId);
            if (!Number.isSafeInteger(parsedMessageId) || parsedMessageId < 1) return;

            try {
                const matching = await sql`
                    SELECT mm.id
                    FROM meeting_messages mm
                    JOIN meetings m ON m.id = mm.meeting_id
                    WHERE mm.id = ${parsedMessageId}
                        AND m.meeting_id = ${currentRoomId}
                        AND m.status = 'active'
                `;
                if (matching.length === 0) return;

                const inserted = await sql`
                    INSERT INTO meeting_message_reactions (message_id, user_id, emoji)
                    VALUES (${parsedMessageId}, ${socket.data.userId}, ${emoji})
                    ON CONFLICT (message_id, user_id, emoji) DO NOTHING
                    RETURNING id
                `;
                if (inserted.length === 0) {
                    await sql`
                        DELETE FROM meeting_message_reactions
                        WHERE message_id = ${parsedMessageId}
                            AND user_id = ${socket.data.userId}
                            AND emoji = ${emoji}
                    `;
                }

                const reactions = await sql`
                    SELECT emoji, COUNT(*)::int AS count, ARRAY_AGG(user_id) AS user_ids
                    FROM meeting_message_reactions
                    WHERE message_id = ${parsedMessageId}
                    GROUP BY emoji
                `;
                io.to(currentRoomId).emit("message-reactions-updated", {
                    messageId: String(parsedMessageId),
                    reactions: reactions.map((reaction) => ({
                        emoji: reaction.emoji,
                        count: Number(reaction.count),
                        userIds: reaction.user_ids,
                    })),
                });
            } catch (error) {
                console.error("Error updating message reaction:", error);
                socket.emit("meeting-action-error", { message: "Reaction could not be saved." });
            }
        });

        socket.on("end-meeting", async ({ roomId } = {}) => {
            if (!isJoined() || roomId !== currentRoomId) return;

            try {
                const endedMeetings = await sql`
                    UPDATE meetings
                    SET status = 'ended', ended_at = NOW()
                    WHERE meeting_id = ${currentRoomId}
                        AND host_id = ${socket.data.userId}
                        AND status = 'active'
                    RETURNING id
                `;
                if (endedMeetings.length === 0) {
                    socket.emit("meeting-action-error", { message: "Only the meeting host can end this meeting." });
                    return;
                }

                io.to(currentRoomId).emit("meeting-ended", { message: "The meeting has been ended by the host." });
                for (const participant of rooms.get(currentRoomId)?.values() || []) {
                    const participantSocket = io.sockets.sockets.get(participant.socketId);
                    if (participantSocket) participantSocket.leave(currentRoomId);
                }
                rooms.delete(currentRoomId);
                removedParticipants.delete(currentRoomId);
                currentRoomId = null;
                currentUser = null;
            } catch (error) {
                console.error("Error ending meeting:", error);
                socket.emit("meeting-action-error", { message: "The meeting could not be ended." });
            }
        });

        socket.on("disconnect", () => {
            if (!currentRoomId || !rooms.has(currentRoomId)) return;
            const roomId = currentRoomId;
            const roomParticipants = rooms.get(roomId);
            if (!roomParticipants.has(socket.id)) {
                if (roomParticipants.size === 0) rooms.delete(roomId);
                return;
            }
            roomParticipants.delete(socket.id);
            if (currentUser?.raisedHand) {
                socket.to(roomId).emit("hand-raised", {
                    socketId: socket.id,
                    userId: currentUser.userId,
                    userName: currentUser.userName,
                    raised: false,
                });
            }

            if (roomParticipants.size === 0) {
                rooms.delete(roomId);
            } else {
                socket.to(roomId).emit("user-left", { socketId: socket.id, user: currentUser });
            }
        });
    });
}
