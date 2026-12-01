import { SendIcon, SmileIcon, XIcon } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react'
import EmojiPicker, { SuggestionMode } from 'emoji-picker-react'

const messageReactionOptions = [
    String.fromCodePoint(0x1f44d), String.fromCodePoint(0x2764, 0xfe0f),
    String.fromCodePoint(0x1f602), String.fromCodePoint(0x1f44f), String.fromCodePoint(0x1f389),
];

const ChatPanel = ({ isOpen, onClose, messages, onSendMessage, onToggleMessageReaction, currentUser }) => {

    const [text, setText] = useState("");
    const [isEmojiPickerOpen, setIsEmojiPickerOpen] = useState(false)
    const messagesEndRef = useRef(null)
    const emojiPickerRef = useRef(null)
    const emojiButtonRef = useRef(null)
    const messageInputRef = useRef(null)

    useEffect(()=>{
        if(!isEmojiPickerOpen) return;

        const handlePointerDown = (event)=>{
            if(!emojiPickerRef.current?.contains(event.target)){
                setIsEmojiPickerOpen(false)
            }
        }
        const handleKeyDown = (event)=>{
            if(event.key === 'Escape'){
                setIsEmojiPickerOpen(false)
                emojiButtonRef.current?.focus()
            }
        }

        document.addEventListener('pointerdown', handlePointerDown)
        document.addEventListener('keydown', handleKeyDown)
        return ()=>{
            document.removeEventListener('pointerdown', handlePointerDown)
            document.removeEventListener('keydown', handleKeyDown)
        }
    }, [isEmojiPickerOpen])

    useEffect(()=>{
        if(isOpen){
            messagesEndRef.current?.scrollIntoView({behavior: "smooth"})
        }
    }, [messages, isOpen])

    const handleSubmit = (e)=>{
        e.preventDefault();
        if(text.trim()){
            onSendMessage(text);
            setText("")
        }
    }

    if(!isOpen) return null;

  return (
    <aside className='w-full sm:w-80 h-full bg-white border-l border-slate-200 
    flex flex-col z-30 shadow-2xl animate-in slide-in-from-right duration-200'>
        {/**Header */}
        <div className='p-4 border-b border-slate-200 flex items-center justify-between'>
            <h3 className='font-medium text-slate-900 text-base flex items-center gap-2'>
                In-Meeting Chat
            </h3>
            <button onClick={onClose}
            className='p-1.5 rounded-xl hover:bg-slate-100 text-slate-500 
            hover:text-slate-900 transition-colors cursor-pointer'>
                <XIcon className='w-5 h-5' />
            </button>
        </div>

        {/**Messages Container */}
        <div className='flex-1 p-4 overflow-y-auto space-y-4'>
            {messages.length === 0 ? (
                <div className='h-full flex flex-col items-center justify-center 
                text-center text-slate-400 text-sm'>
                    <p>No messages yet.</p>
                    <p className='text-xs mt-1 text-slate-400'>Send a message to start chatting with participants!!</p>
                </div>
            ) : (
                messages.map((msg, index)=>{
                    const isMe = msg.senderId === currentUser?.id;
                    return (
                        <div key={msg.id || index}
                        className={`flex flex-col ${isMe ? "items-end" : "items-start"}`}>
                            <div className='flex items-center gap-2 mb-1'>
                                <span className='text-xs font-semibold text-slate-500'>
                                {isMe ? "You" : msg.senderName}</span>
                                <span className='text-[10px] text-slate-400'>{msg.time}</span>
                            </div>
                            <div className={`px-3.5 py-2.5 rounded-2xl max-w-[85%] text-sm leading-relaxed 
                                shadow-xs ${isMe ? "bg-primary text-white rounded-tr-none font-medium" : 
                                "bg-slate-100 text-slate-800 rounded-tl-none border border-slate-200 font-mediu"}`}>
                            {msg.text}
                            </div>
                            <div className="mt-1 flex flex-wrap gap-1">
                                {messageReactionOptions.map((emoji) => {
                                    const reaction = (msg.reactions || []).find((item) => item.emoji === emoji);
                                    const selected = reaction?.userIds?.includes(currentUser?.id);
                                    return <button key={emoji} type="button"
                                        onClick={() => onToggleMessageReaction?.(msg.id, emoji)}
                                        aria-label={`${emoji} reaction${reaction?.count ? `, ${reaction.count}` : ""}`}
                                        aria-pressed={Boolean(selected)}
                                        className={`rounded-full border px-2 py-0.5 text-xs ${selected ? "border-primary bg-primary/10" : "border-slate-200 bg-white hover:bg-slate-100"}`}>
                                        {emoji}{reaction?.count > 0 && <span className="ml-1">{reaction.count}</span>}
                                    </button>;
                                })}
                            </div>
                        </div>
                    )
                })
            )}

            <div ref={messagesEndRef} />
        </div>

        {/** Send Form */}
        <form onSubmit={handleSubmit} 
        className='p-3 border-t border-slate-200 bg-slate-50 flex items-center gap-2'>
            <div ref={emojiPickerRef} className='relative shrink-0'>
                {isEmojiPickerOpen && (
                    <div className='absolute bottom-[calc(100%+0.75rem)] right-0 z-50 w-[min(352px,calc(100vw-2rem))] overflow-hidden rounded-2xl shadow-xl'>
                        <EmojiPicker
                            onEmojiClick={({emoji})=>{
                                setText((currentText)=>currentText + emoji)
                                setIsEmojiPickerOpen(false)
                                messageInputRef.current?.focus()
                            }}
                            suggestedEmojisMode={SuggestionMode.RECENT}
                            width='100%'
                            height='min(400px, 55vh)'
                            previewConfig={{showPreview: false}}
                            colorScheme='light'
                        />
                    </div>
                )}
                <button
                    ref={emojiButtonRef}
                    type='button'
                    onClick={()=>setIsEmojiPickerOpen((open)=>!open)}
                    aria-label={isEmojiPickerOpen ? 'Close emoji picker' : 'Open emoji picker'}
                    aria-haspopup='dialog'
                    aria-expanded={isEmojiPickerOpen}
                    className='p-2.5 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-primary transition-colors cursor-pointer'
                >
                    <SmileIcon className='w-4 h-4' />
                </button>
            </div>
            <input type='text'
            ref={messageInputRef}
            placeholder='Type a message...'
            value={text}
            onChange={(e) => setText(e.target.value)}
            className='flex-1 bg-white border border-primary-border/80 
            focus:border-primary rounded-xl px-3.5 py-2.5 text-sm text-slate-900 
            placeholder-slate-400 outline-none transition-all shadow-xs' />

            <button
            type='submit'
            disabled={!text.trim()}
            className='p-2.5 rounded-xl bg-primary hover:bg-primary-hover 
            text-white disabled:opacity-40 transition-all cursor-pointer shadow-xs'>
                <SendIcon className='w-4 h-4'/>
            </button>
        </form>
    </aside>
  )
}

export default ChatPanel
