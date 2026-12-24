import { useEffect, useRef } from "react";
import { createGame } from "./game/main.js";
import "./game/game.css";
import "./game/career.css";

/**
 * Thin host for the Rove Racing game. The game itself is plain JavaScript
 * (Three.js + DOM) living in src/game/ and mounts into this container.
 */
export default function App() {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const game = createGame(host);
    return () => game.dispose();
  }, []);

  return <div ref={hostRef} className="game-host" />;
}
