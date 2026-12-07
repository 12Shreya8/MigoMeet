import React from 'react'
import VideoTile from './VideoTile'

const VideoGrid = ({localStream, localVideoTrack, localScreenShareTrack, localUser, remoteUsers, audioEnabled, videoEnabled, screenShareEnabled}) => {
    const remoteScreenShares = remoteUsers.filter((remote) => remote.screenShareTrack)
    const totalTiles = 1 + remoteUsers.length + (screenShareEnabled && localScreenShareTrack ? 1 : 0) + remoteScreenShares.length

    // Determine grid columns dynamically
    const getGridClass = () =>{
        if (totalTiles === 1) return "grid-cols-1 max-w-4xl"
        if (totalTiles === 2) return "grid-cols-1 md:grid-cols-2 max-w-5xl"
        if (totalTiles <= 4) return "grid-cols-1 md:grid-cols-2 max-w-5xl"
        if (totalTiles <= 6) return "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 max-w-7xl"
        return "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 max-w-7xl"

    }
  return (
    <div className='flex-1 w-full flex items-center justify-center p-4 overflow-y-auto'>
        <div className={`w-full grid gap-4 ${getGridClass()} aspect-video max-h-[calc(100vh-140px)] transition-all duration-300`}>
            {screenShareEnabled && localScreenShareTrack && (
                <VideoTile
                    track={localScreenShareTrack}
                    name={`${localUser?.name || "You"}'s screen`}
                    isLocal={true}
                    isScreenShare={true}
                    videoEnabled={true} />
            )}
            {remoteScreenShares.map((remote) => (
                <VideoTile
                    key={`screen-${remote.socketId}`}
                    track={remote.screenShareTrack}
                    name={`${remote.userName}'s screen`}
                    isLocal={false}
                    isScreenShare={true}
                    videoEnabled={true} />
            ))}
            {/** Local User Tile */}
            <VideoTile stream={localStream}
            track={localVideoTrack}
            name={localUser?.name || "You"}
            isLocal={true}
            audioEnabled={audioEnabled}
            videoEnabled={videoEnabled} />

            {/**Remote Users Tiles */}
            {remoteUsers.map((remote)=>(
                <VideoTile
                key={remote.socketId}
                stream={remote.stream}
                track={remote.videoTrack}
                audioTrack={remote.audioTrack}
                name={remote.userName}
                isLocal={false}
                audioEnabled={remote.audioEnabled}
                videoEnabled={remote.videoEnabled} />
            ))}
        </div>
    </div>
  )
}

export default VideoGrid