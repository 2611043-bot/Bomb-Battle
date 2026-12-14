import { useState } from "react";
import { TitleScreen } from "./components/TitleScreen";
import { GameScreen } from "./components/GameScreen";
import { RoomList } from "./components/RoomList";
import { RoomCreate } from "./components/RoomCreate";
import { RoomWait } from "./components/RoomWait";
import { SocketProvider } from "./contexts/SocketContext";
import "./components/styles.css";

export default function App() {
  const [view, setView] = useState<
    "title" | "roomList" | "roomCreate" | "roomWait" | "game"
  >("title");
  const [roomId, setRoomId] = useState<string | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [playerName, setPlayerName] = useState<string | null>(null);

  return (
    <SocketProvider>
      <div className="app">
        {view === "title" ? (
          <TitleScreen
            onStart={() => setView("roomList")}
            onHowToPlay={() => {}}
            onSettings={() => {}}
          />
        ) : view === "roomList" ? (
          <RoomList
            onCreateRoom={() => setView("roomCreate")}
            onJoinRoom={(id, pname, pid) => {
              setRoomId(id);
              setPlayerName(pname);
              setPlayerId(pid);
              setView("roomWait");
            }}
          />
        ) : view === "roomCreate" ? (
          <RoomCreate
            onBack={() => setView("roomList")}
            onRoomCreated={(id, pid) => {
              setRoomId(id);
              setPlayerId(pid);
              setView("roomWait");
            }}
          />
        ) : view === "roomWait" ? (
          <RoomWait
            roomId={roomId!}
            playerId={playerId!}
            playerName={playerName!}
            onBack={() => setView("roomList")}
            onStartGame={() => setView("game")}
          />
        ) : (
          <GameScreen
            roomId={roomId!}
            playerId={playerId!}
            playerName={playerName!}
            onBack={() => setView("title")}
          />
        )}
      </div>
    </SocketProvider>
  );
}
