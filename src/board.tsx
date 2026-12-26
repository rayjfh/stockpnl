import { createRoot } from "react-dom/client";
import { useState } from "react";
import { Activity, Moon, Sun } from "lucide-react";
import "./style.css";
import { Watchlist } from "./Watchlist";
function Board() {
  const [dark, set] = useState(() =>
    localStorage.boardTheme
      ? localStorage.boardTheme === "dark"
      : matchMedia("(prefers-color-scheme: dark)").matches,
  );
  return (
    <div className={dark ? "dark" : "light"}>
      <div className="board-shell">
        <div className="watch-line">
          <h1>
            <Activity />
            盤勢站
          </h1>
          <button
            aria-label="切換配色"
            onClick={() => {
              localStorage.boardTheme = dark ? "light" : "dark";
              set(!dark);
            }}
          >
            {dark ? <Sun /> : <Moon />}
          </button>
        </div>
        <Watchlist board />
      </div>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<Board />);
