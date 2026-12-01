import React from 'react'
import {CrownIcon, MicIcon, MicOffIcon, VideoIcon, VideoOffIcon, XIcon} from 'lucide-react'

const ParticipantList = ({ isOpen, onClose, localUser, localAudio, localVideo, 
remoteUsers, meetingHostId, raisedHands = [], isHost = false, onModerate }) => {

    if(!isOpen) return null;

    const allParticipants = [{
        socketId:"local",
        userId: localUser?.id,
        userName: `${localUser?.name || "You"} (You)`,
        audioEnabled: localAudio,
        videoEnabled: localVideo,
        isLocal: true,
    },
    ...remoteUsers
    ]

  return (
    <aside className='w-full sm:w-80 h-full bg-white border-l border-slate-200 
    flex flex-col z-30 shadow-2xl animate-in slide-in-from-right duration-200'>
        {/**Header */}
        <div className='p-4 border-b border-slate-200 flex items-center justify-between'>
            <h3 className='font-medium text-slate-900 text-base flex items-center gap-2'>
                Participants ({allParticipants.length})
            </h3>
            <button onClick={onClose}
            className='p-1.5 rounded-xl hover:bg-slate-100 text-slate-500 
            hover:text-slate-900 transition-colors cursor-pointer'>
                <XIcon className='w-5 h-5' />
            </button>
        </div>

        {/** List */}
        <div className='flex-1 p-4 overflow-y-auto space-y-3'>
            {allParticipants.map((p)=>{
                const isMeetingHost = meetingHostId && p.userId === meetingHostId;
                const handRaised = raisedHands.some((hand) => hand.userId === p.userId);

                return (
                    <div key={p.socketId}
                    className='flex items-center justify-between p-3 
                    rounded-2xl bg-slate-50 border border-slate-200 shadow-xs'>
                        <div className='flex items-center gap-3'>
                            <div className='w-9 h-9 rounded-full bg-primary-light border 
                            border-primary-border text-primary font-bold flex items-center justify-center text-sm shadow-xs'>
                                {p.userName.charAt(0).toUpperCase()}
                            </div>

                            <div className='flex flex-col'>
                                <span className='text-sm font-medium text-slate-800 flex items-center gap-1.5'>
                                    {p.userName}
                                    {isMeetingHost && <CrownIcon className='w-3.5 h-3.5 text-amber-50' title="Host"/>}
                                    {handRaised && <span className="text-amber-600" title="Hand raised" aria-label="Hand raised">{String.fromCodePoint(0x1f44b)}</span>}
                                </span>
                                {isHost && !p.isLocal && <div className="mt-1 flex gap-1">
                                    <button onClick={() => onModerate(p.socketId, "mute-audio")}
                                        className="rounded-md bg-white px-1.5 py-0.5 text-[10px] text-slate-600 border border-slate-200 hover:bg-slate-100">{p.audioLocked ? "Mic locked" : "Mute"}</button>
                                    {p.audioLocked && <button onClick={() => onModerate(p.socketId, "allow-audio")}
                                        className="rounded-md bg-white px-1.5 py-0.5 text-[10px] text-slate-600 border border-slate-200 hover:bg-slate-100">Allow mic</button>}
                                    <button onClick={() => onModerate(p.socketId, "disable-video")}
                                        className="rounded-md bg-white px-1.5 py-0.5 text-[10px] text-slate-600 border border-slate-200 hover:bg-slate-100">{p.videoLocked ? "Camera locked" : "Turn off video"}</button>
                                    {p.videoLocked && <button onClick={() => onModerate(p.socketId, "allow-video")}
                                        className="rounded-md bg-white px-1.5 py-0.5 text-[10px] text-slate-600 border border-slate-200 hover:bg-slate-100">Allow camera</button>}
                                    <button onClick={() => onModerate(p.socketId, "remove-participant")}
                                        className="rounded-md bg-rose-50 px-1.5 py-0.5 text-[10px] text-rose-700 border border-rose-200 hover:bg-rose-100">Remove</button>
                                </div>}
                            </div>
                        </div>
                    
                        <div className='flex items-center gap-2 text-slate-500'>
                            {p.audioEnabled ? (
                                <MicIcon className='w-4 h-4 text-slate-600' />
                            ) : (
                                <MicOffIcon className='w-4 h-4 text-rose-500' />
                            )}
                            {p.videoEnabled ? (
                                <VideoIcon className='w-4 h-4 text-slate-600' />
                            ) : (
                                <VideoOffIcon className='w-4 h-4 text-rose-500' />
                            )}
                            
                        </div>
                    </div>

                )
            })}

        </div>
    </aside>
  )
}

export default ParticipantList
