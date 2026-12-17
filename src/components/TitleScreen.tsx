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
  const [settingsOpen, setSettingsOpen] = useState(false);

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
          <button className="btn btn-outline" onClick={() => { onHowToPlay(); setRulesOpen(true); }}>
            遊び方
          </button>
          <button className="btn btn-outline" onClick={() => { onSettings(); setSettingsOpen(true); }}>
            設定
          </button>
        </div>

        {rulesOpen && (
          <div className="modal-overlay" onClick={() => setRulesOpen(false)}>
            <div className="modal" onClick={(e) => e.stopPropagation()}>
              <h2>遊び方</h2>
              <div className="howto-content">
                <h3>基本操作</h3>
                <ul>
                  <li>W / A / S / D：移動</li>
                  <li>↑ / ↓ / ← / →：移動</li>
                  <li>Space：爆弾を設置</li>
                </ul>
                <h3>ゲームのルール</h3>
                <ul>
                  <li>爆弾を設置して相手を倒そう！</li>
                  <li>爆風に当たると脱落です。</li>
                  <li>壊せるブロックからアイテムが出ることがあります。</li>
                  <li>最後まで生き残ったプレイヤーの勝利です。</li>
                  <li>制限時間終了時はゲーム内の勝敗判定に従います。</li>
                </ul>
              </div>
              <button className="btn btn-outline" onClick={() => setRulesOpen(false)}>
                閉じる
              </button>
            </div>
          </div>
        )}

        {settingsOpen && (
          <div className="modal-overlay" onClick={() => setSettingsOpen(false)}>
            <div className="modal" onClick={(e) => e.stopPropagation()}>
              <h2>設定</h2>
              <div className="settings-content">
                <h3>サウンド設定</h3>
                <p className="sound-disabled">現在、サウンド機能は未実装です。</p>
              </div>
              <button className="btn btn-outline" onClick={() => setSettingsOpen(false)}>
                閉じる
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
