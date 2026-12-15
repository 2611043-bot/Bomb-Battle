import { useEffect, useRef } from "react";
import Phaser from "phaser";
import { useSocket } from "../contexts/SocketContext";
import { GameScene } from "../scenes/GameScene";

interface GameScreenProps {
  roomId: string;
  playerId: string;
  playerName: string;
  onBack: () => void;
}

export const GameScreen: React.FC<GameScreenProps> = ({
  roomId,
  playerId,
  playerName,
  onBack,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<Phaser.Game | null>(null);
  const { socket } = useSocket();

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const config: Phaser.Types.Core.GameConfig = {
      type: Phaser.AUTO,
      parent: container,
      width: 720,
      height: 640,
      backgroundColor: "#ffd6ff",
      scene: [GameScene],
      scale: {
        mode: Phaser.Scale.FIT,
        autoCenter: Phaser.Scale.CENTER_BOTH,
      },
      render: {
        pixelArt: false,
      },
    };

    const game = new Phaser.Game(config);
    gameRef.current = game;

    return () => {
      if (game) {
        game.destroy(true);
        gameRef.current = null;
      }
    };
  }, []);

  // ソケットとルーム情報をGameSceneに渡す
  useEffect(() => {
    const game = gameRef.current;
    if (!game) return;

    const maxAttempts = 30;
    let attempts = 0;

    const tryConnect = () => {
      const scene = game.scene.getScene("GameScene") as GameScene | null;
      if (scene && socket) {
        scene.setNetworkInfo(socket, roomId, playerId, playerName);
        return;
      }
      attempts++;
      if (attempts < maxAttempts) {
        setTimeout(tryConnect, 100);
      } else {
        console.error("GameScene not found after", maxAttempts, "attempts");
      }
    };

    tryConnect();

    // ゲーム終了後、どちらかがスペースキーを押すと両プレイヤーがタイトルへ戻る
    if (socket) {
      socket.on("game:end", () => {
        onBack();
      });
    }

    return () => {
      if (socket) {
        socket.off("game:end");
      }
    };
  }, [socket, roomId, playerId, playerName, onBack]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onBack();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [onBack]);

  return (
    <div className="game-screen">
      <div className="game-header">
        <button className="btn-back" onClick={onBack}>
          戻る
        </button>
        <div className="game-title">BOMB BATTLE - ルーム: {roomId}</div>
      </div>
      <div className="game-wrapper">
        <div ref={containerRef} className="game-canvas" />
      </div>
    </div>
  );
};
