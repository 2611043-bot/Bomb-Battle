import { useState } from "react";
import { TitleScreen } from "./components/TitleScreen";
import { GameScreen } from "./components/GameScreen";
import "./components/styles.css";

export default function App() {
  const [view, setView] = useState<"title" | "game">("title");

  return (
    <div className="app">
      {view === "title" ? (
        <TitleScreen
          onStart={() => setView("game")}
          onHowToPlay={() => {}}
          onSettings={() => {}}
        />
      ) : (
        <GameScreen onBack={() => setView("title")} />
      )}
    </div>
  );
}
