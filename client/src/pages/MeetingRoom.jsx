import { useCallback, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { dummyMeetingDetails } from '../assets/asset'
import VideoGrid from '../components/meeting/VideoGrid'
import {useWebRTC} from '../hooks/useWebRTC'
import { useChat } from '../hooks/useChat'
import ChatPanel from '../components/meeting/ChatPanel'
import ParticipantList from '../components/meeting/ParticipantList'
import ControlBar from '../components/ControlBar'
import { useAuth, useUser } from '@clerk/react'
import { useMemo } from 'react'
import { useEffect } from 'react'
import Loader from '../components/Loader'
import api from '../config/api.js'

const MeetingRoom = () => {
  const { meetingId } = useParams()
  const navigate = useNavigate()
  const {user} = useUser()
  const {getToken} = useAuth()
  
  const userdata = useMemo(()=>{
    if(!user) return null;
    return {
      id: user.id,
      name: user.fullName || user.firstName || user.primaryEmailAddress?.emailAddress?.split("@")[0] || "User",
      email: user.primaryEmailAddress?.emailAddress || "",
      image: user.imageUrl || "",
    }
  },[user])

  const [meeting, setMeeting] = useState(null)
  const [loadingMeeting, setLoadingMeeting] = useState(true);
  const [isParticipantsOpen, setIsParticipantsOpen] = useState(false)

  // Fetch meeting details to verify validity before enabling webRTC camera access
  useEffect(()=>{
    const fetchMeeting = async ()=>{
      try {
        const token = await getToken();
        const res = await api.get(`/api/meetings/${meetingId}`, {
          headers: { Authorization: `Bearer ${token}`, },
        })
        if(res.data.meeting.status === "ended"){
          toast.error("This meeting has ended");
          navigate("/dashboard");
          return;
        }
        setMeeting(res.data.meeting)
      } catch (error) {
        const errorMsg = error.response?.data?.error || "Meeting not found or has ended";
        toast.error(errorMsg);
        navigate("/dashboard");
      }finally{
        setLoadingMeeting(false);
      }
    }

    fetchMeeting();

  }, [meetingId, navigate, getToken])

  const handleMeetingEnded = useCallback(()=>{
    navigate('/dashboard')
  },[navigate])


  // Initialise WebRTC
  const { localStream, localVideoTrack, localScreenShareTrack, remoteUsers, audioEnabled, videoEnabled, screenShareEnabled,
    audioLocked, videoLocked, raisedHands, reactions,
    toggleAudio, toggleVideo, toggleScreenShare, toggleRaisedHand, sendReaction, moderateParticipant, endMeeting } = useWebRTC(meetingId, userdata, handleMeetingEnded, Boolean(meeting), getToken)

  // Initialise Chat
  const { messages, sendMessage, toggleMessageReaction, unreadCount, isChatOpen, toggleChat} = useChat(meetingId, userdata)

  const hostId = meeting?.host?.id || meeting?.host;
  const isHost = Boolean(userdata?.id && hostId && hostId.toString() === userdata.id.toString())

  const handleLeave = () =>{
    toast("You left the meeting");
    navigate("/dashboard")
  }

  const handleEndMeeting = () =>{
    toast("Meeting ended for all participants");
    endMeeting();
  }

  if(loadingMeeting){
    return <Loader text='Joining meeting room...' />
  }
  
  return (
    <div className='h-screen w-screen bg-slate-100 text-slate-900 flex flex-col 
    overflow-hidden relative font-sans'>
      {/** Top Bar */}
      <header className='w-full bg-white/80 backdrop-blur-md px-6 py-3 border-b 
      border-slate-200 flex items-center justify-between z-30 shadow-xs'>
        <div className='flex items-center gap-3'>
          <h2 className='text-base font-semibold text-slate-900 tracking-tight'>
            {dummyMeetingDetails.title} ({meetingId || dummyMeetingDetails.meetingId})
          </h2>
          <span className='size-1.5 rounded-full bg-emerald-500 animate-pulse' />
        </div>
      </header>

      {/** Main Content Area (Video Grid + Slide Panels) */}
      <div className='flex-1 flex overflow-hidden relative'>
        <div className="absolute top-4 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-2 pointer-events-none">
          {reactions.map((reaction) => <div key={reaction.id} className="rounded-full bg-white/95 px-4 py-2 shadow-lg border border-slate-200 animate-in fade-in slide-in-from-top-2">
            <span className="mr-2 text-2xl">{reaction.emoji}</span><span className="text-sm text-slate-700">{reaction.userName}</span>
          </div>)}
        </div>
        {/** Video Grid Center */}
        <VideoGrid
        localStream={localStream}
        localVideoTrack={localVideoTrack}
        localScreenShareTrack={localScreenShareTrack}
        localUser={userdata}
        remoteUsers={remoteUsers}
        audioEnabled={audioEnabled}
        videoEnabled={videoEnabled}
        screenShareEnabled={screenShareEnabled} />

        {/** In-Meeting Chat Drawer */}
        <ChatPanel 
        isOpen={isChatOpen}
        onClose={toggleChat}
        messages={messages}
        onSendMessage={sendMessage}
        onToggleMessageReaction={toggleMessageReaction}
        currentUser={userdata}
        />

        {/** Participants Drawer */}
        <ParticipantList 
        isOpen={isParticipantsOpen}
        onClose={()=>setIsParticipantsOpen(false)}
        localUser = {userdata}
        localAudio={audioEnabled}
        localVideo={videoEnabled}
        remoteUsers={remoteUsers}
        meetingHostId={meeting?.host?.id || meeting?.host}
        raisedHands={raisedHands}
        isHost={isHost}
        onModerate={moderateParticipant}
        />

      </div>

      {/** Bottom Floating Control Bar */}
        <ControlBar
         roomId={meetingId || dummyMeetingDetails.meetingId}
         audioEnabled={audioEnabled}
         videoEnabled={videoEnabled}
         audioLocked={audioLocked}
         videoLocked={videoLocked}
         onToggleAudio={toggleAudio}
         onToggleVideo={toggleVideo}
         screenShareEnabled={screenShareEnabled}
         onToggleScreenShare={toggleScreenShare}
         onToggleChat={toggleChat}
         onToggleParticipants={()=> setIsParticipantsOpen((prev)=> !prev)}
         isChatOpen={isChatOpen}
         isParticipantsOpen={isParticipantsOpen}
         onToggleRaisedHand={toggleRaisedHand}
         isHandRaised={raisedHands.some((hand) => hand.userId === userdata?.id)}
         onSendReaction={sendReaction}
         unreadCount={unreadCount}
         participantCount={1 + remoteUsers.length}
         isHost={isHost}
         onLeave={handleLeave}
         onEndMeeting={handleEndMeeting}
        />
    </div>
  )
}

export default MeetingRoom
