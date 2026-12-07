import { CheckIcon, CopyIcon, HandIcon, MessageSquareIcon, MicIcon, MicOffIcon, MonitorIcon, MonitorOffIcon, PhoneOffIcon, SmileIcon, UsersIcon, VideoIcon, VideoOffIcon } from 'lucide-react'
import React, { useState } from 'react'
import toast from 'react-hot-toast'

const ControlBar = ({roomId, audioEnabled, videoEnabled, screenShareEnabled = false, audioLocked = false, videoLocked = false, onToggleAudio, onToggleVideo, onToggleScreenShare,
onToggleChat, onToggleParticipants, isChatOpen, isParticipantsOpen, unreadCount,
onToggleRaisedHand, isHandRaised, onSendReaction,
participantCount, isHost, onLeave, onEndMeeting}) => {

    const [copied, setCopied] = useState(false)
    const [isReactionMenuOpen, setIsReactionMenuOpen] = useState(false)

    const copyMeetingId = async ()=>{
    try {
        await navigator.clipboard.writeText(window.location.href)
    } catch {
        toast.error("Could not copy meeting link.")
        return
    }
    setCopied(true)
    toast.success("Meeting link copied!")
    setTimeout(()=>setCopied(false), 2000)
}

  return (
    <footer className='w-full bg-white/90 backdrop-blur-md border-t border-slate-200/80
    px-6 py-4 flex items-center justify-between z-40 shadow-1g shadow-slate-200/50'>
        {/**Left info / Copy Link */}
        <div className="hidden sm:flex items-center gap-3">
            <span className="text-xs font-medium text-slate-600 font-mono 
            tracking-wider">Id: {roomId}</span>
            <button onClick={copyMeetingId}
            className='p-2 rounded-x1 bg-slate-100 hover:bg-slate-200 border
            border-slate-300 text-slate-700 hover:text-slate-900 flex items-center gap-1.5
            text-xs font-medium cursor-pointer transition-all'>
                {copied ? <CheckIcon className="w-3.5 h-3.5 text-emerald-600"/> : <CopyIcon
                className="w-3.5 h-3.5" />}
                <span>{copied ? "Copied" : "Copy Link"}</span>
            </button>
        </div>

        {/**Center Controls */}
        <div className='flex items-center gap-3 mx-auto sm:mx-0'>
            {/**Audio Toggle */}
            <button onClick={onToggleAudio} disabled={audioLocked}
            className={`p-3.5 rounded-2xl transition-all cursor-pointer border 
            ${audioEnabled ? "bg-slate-100 hover:bg-slate-200 text-slate-800 border-slate-300 shadow-xs" 
                : "bg-rose-50 hover:bg-rose-100 text-rose-600 border-rose-200 shadow-xs" }`}
                title={audioLocked ? "Microphone disabled by host" : audioEnabled ? "Mute Microphone" : "Unmute Microphone"}>
                {audioEnabled ? <MicIcon className='w-5 h-5' /> : <MicOffIcon className='w-5 h-5' />}
            </button>

            {/**Video Toggle */}
            <button onClick={onToggleVideo} disabled={videoLocked}
            className={`p-3.5 rounded-2xl transition-all cursor-pointer border 
            ${videoEnabled ? "bg-slate-100 hover:bg-slate-200 text-slate-800 border-slate-300 shadow-xs" 
                : "bg-rose-50 hover:bg-rose-100 text-rose-600 border-rose-200 shadow-xs" }`}
                title={videoLocked ? "Camera disabled by host" : videoEnabled ? "Turn Off Camera" : "Turn On Camera"}>
                {videoEnabled ? <VideoIcon className='w-5 h-5' /> : <VideoOffIcon className='w-5 h-5' />}
            </button>

            <button onClick={onToggleScreenShare}
            className={`p-3.5 rounded-2xl transition-all cursor-pointer border
            ${screenShareEnabled
                ? "bg-indigo-600 text-white border-indigo-500 shadow-md shadow-indigo-500/20"
                : "bg-slate-100 hover:bg-slate-200 text-slate-800 border-slate-300 shadow-xs"}`}
                title={screenShareEnabled ? "Stop Screen Sharing" : "Share Screen"}
                aria-label={screenShareEnabled ? "Stop Screen Sharing" : "Share Screen"}>
                {screenShareEnabled ? <MonitorOffIcon className='w-5 h-5' /> : <MonitorIcon className='w-5 h-5' />}
            </button>

            <div className="relative">
                <button onClick={() => setIsReactionMenuOpen((open) => !open)}
                className="p-3.5 rounded-2xl transition-all cursor-pointer border bg-slate-100 hover:bg-slate-200 text-slate-800 border-slate-300 shadow-xs"
                title="Send a reaction" aria-label="Send a reaction" aria-expanded={isReactionMenuOpen}>
                    <SmileIcon className="w-5 h-5" />
                </button>
                {isReactionMenuOpen && <div className="absolute bottom-full mb-2 left-1/2 -translate-x-1/2 flex gap-1 rounded-xl bg-white p-2 shadow-xl border border-slate-200 z-50">
                    {[String.fromCodePoint(0x1f44d), String.fromCodePoint(0x2764, 0xfe0f), String.fromCodePoint(0x1f602), String.fromCodePoint(0x1f44f), String.fromCodePoint(0x1f389)].map((emoji) => <button key={emoji} type="button"
                        onClick={() => { onSendReaction(emoji); setIsReactionMenuOpen(false) }}
                        className="rounded-lg p-2 text-xl hover:bg-slate-100" aria-label={`Send ${emoji} reaction`}>{emoji}</button>)}
                </div>}
            </div>
            <button onClick={onToggleRaisedHand}
            className={`p-3.5 rounded-2xl transition-all cursor-pointer border ${isHandRaised ? "bg-amber-100 text-amber-800 border-amber-300" : "bg-slate-100 hover:bg-slate-200 text-slate-800 border-slate-300"}`}
            title={isHandRaised ? "Lower hand" : "Raise hand"} aria-label={isHandRaised ? "Lower hand" : "Raise hand"}>
                <HandIcon className="w-5 h-5" />
            </button>

            {/**Chat Toggle */}
            <button onClick={onToggleChat}
            className={`p-3.5 rounded-2xl transition-all cursor-pointer border ${isChatOpen 
                ? "bg-primary text-white border-primary shadow-md shadow-primary/20"
                : "bg-slate-100 hover:bg-slate-200 text-slate-800 border-slate-300 shadow-xs"}`}
                title= "Toggle In-Meeting Chat">
                <MessageSquareIcon className='w-5 h-5' />
                {unreadCount > 0 && !isChatOpen && (
                    <span className='absolute -top-1 -right-1 bg-primary text-white text-[10px]
                    font-bold w-5 h-5 rounded-full flex items-center justify-center border-2
                    border-white shadow-xs'>
                        {unreadCount}
                    </span>
                )}
            </button>

            {/**Participants Toggle  */}
            <button onClick={onToggleParticipants}
            className={`relative p-3.5 rounded-2xl transition-all cursor-pointer border ${isParticipantsOpen 
                ? "bg-primary text-white border-primary shadow-md shadow-primary/20"
                : "bg-slate-100 hover:bg-slate-200 text-slate-800 border-slate-300 shadow-xs"}`}
                title= "Total Participants List">
                <UsersIcon className='w-5 h-5' />
               
                <span className='absolute -top-1 -right-1 bg-slate-200 text-slate-800 text-
                [10px] font-bold px-1.5 py-0.5 rounded-full border border-slate-300'>
                    {participantCount}
                </span>
    
            </button>

            {/**Leave / End Meeting Button  */}
            {isHost ? (
                <button onClick={onEndMeeting}
                className="p-3.5 rounded-2xl bg-red-600 hover:bg-red-700 text-white
                shadow-1g shadow-red-500/25 transition-all cursor-pointer border
                border-red-500 ml-2 font-medium text-xs flex items-center gap-1.5"
                title="End Meeting for All">
                    <PhoneOffIcon className='w-5 h-5' />
                    <span className='hidden md:inline'>End Meeting</span>
                </button>
            ) : (
                <button onClick={onLeave}
                className="p-3.5 rounded-2xl bg-red-600 hover:bg-red-700 text-white
                shadow-1g shadow-red-500/25 transition-all cursor-pointer border
                border-red-500 ml-2"
                title="Leave Meeting">
                    <PhoneOffIcon className='w-5 h-5' />
                </button>
            )}

        </div>

        {/**Right placeholder */}
        <div className='hidden sm:block w-32 text-right'>
            <span className='font-medium text-slate-400'>MeetUp Room</span>
        </div>
    </footer>
  )
}

export default ControlBar
