import { useState } from "react";

export interface RoomCreateProps {
  onBack: () => void;
  onRoomCreated: (roomId: string, playerId: string) => void;
}

export const RoomCreate: React.FC<RoomCreateProps> = ({
  onBack,
  onRoomCreated,
}) => {
  const [roomName, setRoomName] = useState("");
  const [playerName, setPlayerName] = useState("");
  const [mode, setMode] = useState<"individual" | "team">("individual");
  const [maxPlayers, setMaxPlayers] = useState(4);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: roomName || "無題のルーム",
          mode,
          maxPlayers,
          playerName: playerName || "プレイヤー",
        }),
      });
      if (!res.ok) throw new Error("Failed to create room");
      const data = await res.json();
      onRoomCreated(data.roomId, data.playerId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unknown error");
    } finally {
      setLoading(false);
    }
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
        <p className="title-subtitle">ルーム作成</p>

        {error && (
          <div className="rules-card" style={{ borderColor: "#ff4422" }}>
            <p style={{ color: "#ff4422", margin: 0 }}>{error}</p>
          </div>
        )}

        <form onSubmit={handleCreate} className="create-form">
          <div className="form-field">
            <label>ルーム名</label>
            <input
              type="text"
              value={roomName}
              onChange={(e) => setRoomName(e.target.value)}
              placeholder="無題のルーム"
            />
          </div>
          <div className="form-field">
            <label>プレイヤー名</label>
            <input
              type="text"
              value={playerName}
              onChange={(e) => setPlayerName(e.target.value)}
              placeholder="プレイヤー"
            />
          </div>
          <div className="form-field">
            <label>ゲームモード</label>
            <div className="radio-group">
              <label className="radio-label">
                <input
                  type="radio"
                  name="mode"
                  value="individual"
                  checked={mode === "individual"}
                  onChange={() => setMode("individual")}
                />
                個人戦
              </label>
              <label className="radio-label">
                <input
                  type="radio"
                  name="mode"
                  value="team"
                  checked={mode === "team"}
                  onChange={() => setMode("team")}
                />
                チーム戦
              </label>
            </div>
          </div>
          <div className="form-field">
            <label>最大人数</label>
            <select
              value={maxPlayers}
              onChange={(e) => setMaxPlayers(parseInt(e.target.value, 10))}
            >
              <option value={2}>2人</option>
              <option value={3}>3人</option>
              <option value={4}>4人</option>
            </select>
          </div>

          <div className="button-group">
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? "作成中..." : "ルーム作成"}
            </button>
            <button type="button" className="btn btn-outline" onClick={onBack}>
              戻る
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
