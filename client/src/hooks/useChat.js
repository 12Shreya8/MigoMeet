import { useCallback, useState } from "react"
import { useRef } from "react";
import { useEffect } from "react";
import { socket } from "../config/socket";

export const useChat = (roomId, user)=>{
    const userId = user?.id;
    const userName = user?.name;
    const [messages, setMessages] = useState([])
    const [unreadCount, setUnreadCount] = useState(0);
    const [isChatOpen, setIsChatOpen] = useState(false)

    const isChatOpenRef = useRef(isChatOpen);
    useEffect(()=>{
        isChatOpenRef.current = isChatOpen;
    },[isChatOpen])

    useEffect(()=>{
        if(!roomId) return;
        const handleReceiveMessage = (message)=>{
            setMessages((prev)=>prev.some((existing)=>String(existing.id) === String(message.id))
                ? prev : [...prev, message]);
            if(!isChatOpenRef.current){
                setUnreadCount((prev)=>prev+1);
            }
        }
        const handleChatHistory = (history)=>setMessages((previous)=>{
            const restored = Array.isArray(history) ? history : [];
            const ids = new Set(restored.map((message)=>String(message.id)));
            return [...restored, ...previous.filter((message)=>!ids.has(String(message.id)))];
        });
        const handleMessageReactions = ({messageId, reactions})=>{
            setMessages((previous)=>previous.map((message)=>String(message.id) === String(messageId)
                ? {...message, reactions: Array.isArray(reactions) ? reactions : []}
                : message));
        };
        socket.on("receive-message", handleReceiveMessage)
        socket.on("chat-history", handleChatHistory)
        socket.on("message-reactions-updated", handleMessageReactions)

        return ()=>{
            socket.off("receive-message", handleReceiveMessage)
            socket.off("chat-history", handleChatHistory)
            socket.off("message-reactions-updated", handleMessageReactions)
        }
    },[roomId])

    const sendMessage = useCallback(
        (text)=>{
            if(!text.trim() || !userId) return;

            const message = {
                id: Date.now().toString(),
                text: text.trim(),
                senderName: userName || "You",
                senderId: userId,
                time: new Date().toLocaleTimeString([], { hour: "2-digit", minute:"2-digit" }),
            }
            socket.emit("send-message", {roomId, message})
        },
        [roomId, userId, userName]
    );

    const toggleMessageReaction = useCallback((messageId, emoji)=>{
        if (!roomId || !user?.id || !messageId) return;
        socket.emit("toggle-message-reaction", {roomId, messageId, emoji});
    }, [roomId, user?.id]);

    const toggleChat = useCallback(()=>{
        setIsChatOpen((prev)=>{
            if(!prev) setUnreadCount(0);
            return !prev;
        })
    },[])

    return {
        messages,
        sendMessage,
        toggleMessageReaction,
        unreadCount,
        isChatOpen,
        toggleChat
    }
}
