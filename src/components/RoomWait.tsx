import { useState, useEffect, useRef } from "react";
import { useSocket } from "../contexts/SocketContext";

interface RoomWaitProps {
  roomId: string;
  playerId: string;
  playerName: string;
  onBack: () => void;
  onStartGame: () => void;
}

export const RoomWait: React.FC<RoomWaitProps> = ({
  roomId,
  playerId,
  playerName,
  onBack,
  onStartGame,
}) => {
  const [room, setRoom] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isHost, setIsHost] = useState(false);
  const [myPlayerName, setMyPlayerName] = useState(playerName);
  const [showRenameInput, setShowRenameInput] = useState(false);
  const [newName, setNewName] = useState(playerName);
  const { socket, isConnected } = useSocket();

  const joinAttemptedRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const isPollingRef = useRef(true);

  useEffect(() => {
    isPollingRef.current = true;
    fetchRoom();
    const interval = setInterval(fetchRoom, 2000);

    if (!socket) return;

    // ルームに参加（playerIdを明示して重複防止）
    if (!joinAttemptedRef.current && isConnected) {
      joinAttemptedRef.current = true;
      socket.emit(
        "room:join",
        roomId,
        playerName,
        playerId,
        (result: { ok: boolean; playerId?: string; error?: string }) => {
          if (!result.ok) {
            console.error("Room join failed:", result.error);
          }
        }
      );
    }

    socket.on("game:start", () => {
      // ホスト以外のプレイヤーも試合開始通知を受け取りゲーム画面へ遷移
      isPollingRef.current = false;
      onStartGame();
    });

    socket.on("room:updated", (roomData: any) => {
      setRoom(roomData);
      setIsHost(roomData.players.some((p: any) => p.id === playerId && p.isHost));
      const myPlayer = roomData.players.find((p: any) => p.id === playerId);
      if (myPlayer && myPlayer.name !== myPlayerName) {
        setMyPlayerName(myPlayer.name);
      }
    });

    socket.on("disconnect", () => {
      console.log("Socket disconnected");
    });

    return () => {
      isPollingRef.current = false;
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
      clearInterval(interval);
      // ソケットはAppレベルで管理するため、ここで切断しない
      // イベントリスナーのみ削除
      socket.off("game:start");
      socket.off("disconnect");
    };
  }, [socket, isConnected, roomId, playerId, playerName]);

  // ソケット接続後、まだ参加していなければroom:joinを送信
  useEffect(() => {
    if (socket && isConnected && !joinAttemptedRef.current) {
      joinAttemptedRef.current = true;
      socket.emit(
        "room:join",
        roomId,
        playerName,
        playerId,
        (result: { ok: boolean; playerId?: string; error?: string }) => {
          if (!result.ok) {
            console.error("Room join failed:", result.error);
          }
        }
      );
    }
  }, [socket, isConnected, roomId, playerId, playerName]);

  async function fetchRoom() {
    if (!isPollingRef.current) return;

    // 既存のリクエストをキャンセル
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const res = await fetch(`/api/rooms/${roomId}`, {
        signal: controller.signal,
      });
      if (res.status === 404) {
        // ルームが既に削除されている - エラーとして扱わず、ポーリングを停止
        isPollingRef.current = false;
        setRoom(null);
        setLoading(false);
        return;
      }
      if (!res.ok) throw new Error("Failed to fetch room");
      const data = await res.json();
      setRoom(data);
      setIsHost(data.players.some((p: any) => p.id === playerId && p.isHost));
    } catch (e) {
      // AbortError は正常なキャンセルなのでエラーとして扱わない
      if (e instanceof DOMException && e.name === "AbortError") {
        return;
      }
      setError(e instanceof Error ? e.message : "Unknown error");
    } finally {
      setLoading(false);
      abortControllerRef.current = null;
    }
  }

  async function handleLeave() {
    try {
      const controller = new AbortController();
      abortControllerRef.current = controller;
      await fetch(`/api/rooms/${roomId}/leave`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerId }),
        signal: controller.signal,
      });
    } catch {
      // ignore
    }
    abortControllerRef.current = null;
    onBack();
  }

  async function handleStart() {
    isPollingRef.current = false;
    try {
      const res = await fetch(`/api/rooms/${roomId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "start" }),
      });
      if (!res.ok) throw new Error("Failed to start");
    } catch {
      // REST APIで開始エラーの場合はSocket.IOで送信
      socket?.emit("game:start", roomId);
    }
    onStartGame();
  }

  async function changeName() {
    if (!newName.trim() || newName.trim().length > 20) {
      setError("名前は1文字以上20文字以内で入力してください");
      return;
    }
    try {
      socket?.emit("player:rename", { roomId, playerId, newName: newName.trim() });
      setShowRenameInput(false);
      setNewName(myPlayerName);
    } catch {
      setError("名前変更に失敗しました");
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

  if (!room) {
    return (
      <div className="title">
        <div className="title-content">
          <h1 className="title-text">BOMB BATTLE</h1>
          <p>ルームが見つかりません</p>
          <button className="btn btn-outline" onClick={onBack}>
            戻る
          </button>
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
        <p className="title-subtitle">ルーム待機中</p>

        {error && (
          <div className="rules-card" style={{ borderColor: "#ff4422" }}>
            <p style={{ color: "#ff4422", margin: 0 }}>{error}</p>
          </div>
        )}

        <div className="room-card">
          <div className="room-info">
            <span className="room-name">{room.name}</span>
            <span className="room-mode">
              {room.mode === "team" ? "チーム戦" : "個人戦"}
            </span>
            <span className="room-count">
              {room.players.length} / {room.maxPlayers}
            </span>
          </div>
        </div>

        <h3 style={{ color: "#333", margin: "20px 0 10px 0" }}>参加プレイヤー</h3>
        <div className="player-list">
          {room.players.map((p: any) => (
            <div
              key={p.id}
              className={`player-item ${p.isHost ? "host" : ""}`}
            >
              {p.id === playerId && showRenameInput ? (
                <div style={{ display: "flex", alignItems: "center", gap: 8, width: "100%" }}>
                  <input
                    className="rename-input"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    autoFocus
                  />
                  <button className="btn btn-primary" onClick={changeName}>変更</button>
                  <button className="btn btn-outline" onClick={() => { setShowRenameInput(false); setNewName(myPlayerName); }}>キャンセル</button>
                </div>
              ) : (
                <div style={{ display: "flex", alignItems: "center", gap: 10, width: "100%" }}>
                  <span className="player-name">{p.name}</span>
                  {p.id === playerId && (
                    <button className="change-name-btn" onClick={() => { setShowRenameInput(true); setNewName(p.name); }}>名前変更</button>
                  )}
                  {p.isHost && <span className="host-badge">ホスト</span>}
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="button-group">
          <button className="btn btn-outline" onClick={handleLeave}>
            ルームを退出
          </button>
          {isHost && (
            <button className="btn btn-primary" onClick={handleStart}>
              試合開始
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
