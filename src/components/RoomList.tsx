import { useState, useEffect } from "react";

export interface RoomListItem {
  id: string;
  name: string;
  mode: string;
  maxPlayers: number;
  playerCount: number;
}

interface RoomListProps {
  onCreateRoom: () => void;
  onJoinRoom: (roomId: string, playerName: string, playerId: string) => void;
}

export const RoomList: React.FC<RoomListProps> = ({
  onCreateRoom,
  onJoinRoom,
}) => {
  const [rooms, setRooms] = useState<RoomListItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchRooms();
  }, []);

  async function fetchRooms() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/rooms");
      if (!res.ok) throw new Error("Failed to fetch rooms");
      const data = await res.json();
      setRooms(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  }

  async function handleJoin(roomId: string) {
    setError(null);
    try {
      const playerName = prompt("プレイヤー名を入力してください", "プレイヤー");
      if (!playerName) return;
      const res = await fetch(`/api/rooms/${roomId}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerName }),
      });
      if (!res.ok) throw new Error("Failed to join room");
      const data = await res.json();
      onJoinRoom(roomId, playerName, data.playerId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unknown error");
    }
  }

  if (loading) {
    return (
      <div className="title">
        <div className="title-content">
          <h1 className="title-text">BOMB BATTLE</h1>
          <p>ルームを読み込み中...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="title">
      <div className="title-bg">
        <div className="bubble" style={{ left: "10%", top: "20%", width: "60px", height: "60px", animationDelay: "0s" }} />
        <div className="bubble" style={{ left: "20%", top: "60%", width: "40px", height: "40px", animationDelay: "1s" }} />
        <div className="bubble" style={{ left: "70%", top: "10%", width: "50px", height: "50px", animationDelay: "2s" }} />
        <div className="bubble" style={{ left: "80%", top: "70%", width: "30px", height: "30px", animationDelay: "1.5s" }} />
        <div className="bubble" style={{ left: "50%", top: "40%", width: "45px", height: "45px", animationDelay: "0.5s" }} />
      </div>

      <div className="title-content">
        <h1 className="title-text">BOMB BATTLE</h1>
        <p className="title-subtitle">ルーム一覧</p>

        {error && (
          <div className="rules-card" style={{ borderColor: "#ff4422" }}>
            <p style={{ color: "#ff4422", margin: 0 }}>{error}</p>
          </div>
        )}

        <div className="button-group">
          <button className="btn btn-primary" onClick={onCreateRoom}>
            ルーム作成
          </button>
        </div>

        <div className="room-list">
          {rooms.length === 0 && (
            <p className="empty-text">参加可能なルームはありません</p>
          )}
          {rooms.map((room) => (
            <div key={room.id} className="room-card">
              <div className="room-info">
                <span className="room-name">{room.name}</span>
                <span className="room-mode">
                  {room.mode === "team" ? "チーム戦" : "個人戦"}
                </span>
                <span className="room-count">
                  {room.playerCount} / {room.maxPlayers}
                </span>
              </div>
              <button
                className="btn btn-outline join-btn"
                onClick={() => handleJoin(room.id)}
                disabled={room.playerCount >= room.maxPlayers}
              >
                参加
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
