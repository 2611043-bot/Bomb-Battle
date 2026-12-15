import { useState, useEffect } from "react";

export interface RoomListItem {
  id: string;
  name: string;
  mode: string;
  maxPlayers: number;
  playerCount: number;
  status: string; // "waiting" | "playing" | "finished"
  winnerInfo: any; // { winnerName: string|null, winnerTeam: string|null, draw: boolean }
  finalRanking?: any[]; // 最終ランキング { id, name, team, color, alive }[]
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
  const [playerName, setPlayerName] = useState("");
  const [showResultPopup, setShowResultPopup] = useState(false);
  const [resultRoom, setResultRoom] = useState<RoomListItem | null>(null);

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
    if (!playerName.trim()) {
      setError("プレイヤー名を入力してください");
      return;
    }
    try {
      const res = await fetch(`/api/rooms/${roomId}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerName: playerName.trim() }),
      });
      if (!res.ok) throw new Error("Failed to join room");
      const data = await res.json();
      onJoinRoom(roomId, playerName.trim(), data.playerId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unknown error");
    }
  }

  function showResult(room: RoomListItem) {
    setResultRoom(room);
    setShowResultPopup(true);
  }

  function closeResultPopup() {
    setShowResultPopup(false);
    setResultRoom(null);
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
          <div className="name-input-error">{error}</div>
        )}

        <div className="name-input">
          <label>プレイヤー名</label>
          <input
            type="text"
            value={playerName}
            onChange={(e) => setPlayerName(e.target.value)}
            placeholder="プレイヤー名"
          />
        </div>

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
                {room.status === "finished" && (
                  <span className="room-status finished">終了</span>
                )}
              </div>
              {room.status === "finished" ? (
                <button
                  className="btn btn-outline result-btn"
                  onClick={() => showResult(room)}
                >
                  勝敗
                </button>
              ) : (
                <button
                  className="btn btn-outline join-btn"
                  onClick={() => handleJoin(room.id)}
                  disabled={room.playerCount >= room.maxPlayers}
                >
                  参加
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {showResultPopup && resultRoom && (
        <>
          <div className="title-bg" style={{ zIndex: 50 }} />
          <div className="result-popup">
            <h2>勝敗結果</h2>
            {resultRoom.winnerInfo?.draw ? (
              <p className="result-text">結果：引き分け</p>
            ) : resultRoom.winnerInfo?.winnerTeam ? (
              <p className="result-text">
                優勝チーム：<span style={{ color: teamColor(resultRoom.winnerInfo.winnerTeam) }}>{resultRoom.winnerInfo.winnerTeam}</span>チーム
              </p>
            ) : resultRoom.winnerInfo?.winnerName ? (
              <p className="result-text">
                優勝者：<span style={{ color: "#ff6b6b" }}>{resultRoom.winnerInfo.winnerName}</span>さん
              </p>
            ) : (
              <p className="result-text">結果：不明</p>
            )}
            {/* 順位リスト */}
            {resultRoom.finalRanking && resultRoom.finalRanking.length > 0 ? (
              <div className="ranking-list">
                <h3>順位</h3>
                {resultRoom.finalRanking.map((player: any, index: number) => {
                  const rank = index + 1;
                  const rankLabel = rank === 1 ? "1位" : rank === 2 ? "2位" : rank === 3 ? "3位" : `${rank}位`;
                  const teamLabel = player.team ? `（${player.team}チーム）` : "";
                  return (
                    <div key={player.id} className="ranking-row">
                      <span className="rank">{rankLabel}</span>
                      <span className="player-name">{player.name}</span>{teamLabel}
                      {player.alive ? (
                        <span className="status-badge alive">生存</span>
                      ) : (
                        <span className="status-badge defeated">脱落</span>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : null}
            <button className="btn btn-primary" onClick={closeResultPopup}>
              閉じる
            </button>
          </div>
        </>
      )}
    </div>
  );
};

function teamColor(team: string): string {
  const colors: Record<string, string> = {
    red: "#ff6b6b",
    blue: "#4ecdc4",
    green: "#45b7d1",
    yellow: "#ffe66d",
  };
  return colors[team] || "#333";
}
