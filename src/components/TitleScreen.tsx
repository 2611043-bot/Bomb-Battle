import { useState } from "react";

export const PLAYER_TEAMS: { id: string; name: string; color: string }[] = [
  { id: "red", name: "レッドチーム", color: "#ff6b6b" },
  { id: "blue", name: "ブルーチーム", color: "#4ecdc4" },
  { id: "green", name: "グリーンチーム", color: "#45b7d1" },
  { id: "yellow", name: "イエローチーム", color: "#ffe66d" },
];

export interface TitleScreenProps {
  onStart: () => void;
  onHowToPlay: () => void;
  onSettings: () => void;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  onStart,
  onHowToPlay,
  onSettings,
}) => {
  const [rulesOpen, setRulesOpen] = useState(false);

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
        <p className="title-subtitle">カジュアル・ボンバーマン風対戦ゲーム</p>

        <div className="button-group">
          <button className="btn btn-primary" onClick={onStart}>
            ゲーム開始
          </button>
          <button className="btn btn-outline" onClick={onHowToPlay}>
            遊び方
          </button>
          <button className="btn btn-outline" onClick={onSettings}>
            設定
          </button>
        </div>

        {rulesOpen && (
          <div className="rules-card">
            <h3>遊び方</h3>
            <ul>
              <li>矢印キーで移動、スペースで爆弾設置</li>
              <li>爆風に当たると脱落です</li>
              <li>壊せるブロックからアイテムが出現</li>
              <li>最後まで生き残ったプレイヤーの勝利</li>
              <li>制限時間は3分です</li>
            </ul>
            <button className="btn btn-outline" onClick={() => setRulesOpen(false)}>
              閉じる
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
