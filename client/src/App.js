import React, { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import './App.css';

const socket = io('http://localhost:5000');

function App() {
  const [username, setUsername] = useState('');
  const [hasJoined, setHasJoined] = useState(false);

  const [players, setPlayers] = useState([]);
  const [scores, setScores] = useState({});
  const [drawerName, setDrawerName] = useState('');
  const [isDrawer, setIsDrawer] = useState(false);

  const [messages, setMessages] = useState([]);
  const [guessInput, setGuessInput] = useState('');

  const [wordToDraw, setWordToDraw] = useState('');
  const [waiting, setWaiting] = useState(true);

  const canvasRef = useRef(null);
  const ctxRef = useRef(null);
  const drawing = useRef(false);

  // Join game with username
  const sendUsername = () => {
    if (username.trim()) {
      socket.emit('setUsername', username.trim());
      setHasJoined(true);
    }
  };

  // Setup socket listeners after joining
  useEffect(() => {
    if (!hasJoined) return;

    socket.on('gameState', ({ players, scores, drawerId, drawerName, word, waiting }) => {
      setPlayers(players);
      setScores(scores);
      setDrawerName(drawerName);
      setIsDrawer(socket.id === drawerId);
      setWaiting(waiting);
      setWordToDraw(socket.id === drawerId ? word : '');
    });

    socket.on('message', (msg) => {
      setMessages((prev) => [...prev, msg]);
    });

    socket.on('clearCanvas', () => {
      if (ctxRef.current) {
        ctxRef.current.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
      }
    });

    return () => {
      socket.off('gameState');
      socket.off('message');
      socket.off('clearCanvas');
    };
  }, [hasJoined]);

  // Initialize canvas context
  useEffect(() => {
    if (!hasJoined) return;
    const canvas = canvasRef.current;
    canvas.width = 700;
    canvas.height = 500;
    const ctx = canvas.getContext('2d');
    ctx.lineCap = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#000';
    ctxRef.current = ctx;
  }, [hasJoined]);

  // Drawing handlers
  const startDrawing = (e) => {
    if (!isDrawer) return;
    drawing.current = true;
    draw(e);
  };
  const finishDrawing = () => {
    drawing.current = false;
    ctxRef.current.beginPath();
  };
  const draw = (e) => {
    if (!drawing.current || !isDrawer) return;
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();

    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    ctxRef.current.lineTo(x, y);
    ctxRef.current.stroke();
    ctxRef.current.beginPath();
    ctxRef.current.moveTo(x, y);

    socket.emit('drawing', { x, y });
  };

  // Receive drawing
  useEffect(() => {
    socket.on('drawing', ({ x, y }) => {
      if (isDrawer || !ctxRef.current) return;
      ctxRef.current.lineTo(x, y);
      ctxRef.current.stroke();
      ctxRef.current.beginPath();
      ctxRef.current.moveTo(x, y);
    });

    return () => {
      socket.off('drawing');
    };
  }, [isDrawer]);

  // Send guess
  const sendGuess = (e) => {
    e.preventDefault();
    if (!guessInput.trim()) return;
    socket.emit('guess', guessInput.trim());
    setGuessInput('');
  };

  // --------------------------
  // UI Rendering
  // --------------------------
  return !hasJoined ? (
    <div className="username-prompt">
      <h2>Enter your username:</h2>
      <input
        value={username}
        onChange={(e) => setUsername(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && sendUsername()}
        placeholder="Your name"
        autoFocus
      />
      <button onClick={sendUsername}>Join Game</button>
    </div>
  ) : (
    <div className="app-container">
      <header>
        <h1>Multiplayer Drawing & Guessing Game</h1>
        <div>
          {waiting ? (
            <p className="waiting-msg">Waiting for more players to join...</p>
          ) : (
            <p>
              Drawer: <strong>{drawerName}</strong>
              {isDrawer && wordToDraw && (
                <span className="drawer-word"> — Your word: <em>{wordToDraw}</em></span>
              )}
            </p>
          )}
        </div>
      </header>

      <main className="main-layout">
        <canvas
          ref={canvasRef}
          className={`canvas ${!isDrawer ? 'disabled' : ''}`}
          onMouseDown={startDrawing}
          onMouseUp={finishDrawing}
          onMouseMove={draw}
          onMouseLeave={finishDrawing}
        />

        <aside className="sidebar">
          <section className="players">
            <h3>Players & Scores</h3>
            <ul>
              {players.map((p) => (
                <li key={p.id} className={p.id === socket.id ? 'you' : ''}>
                  {p.name} — {scores[p.id] || 0} pts {p.id === socket.id ? '(You)' : ''}
                </li>
              ))}
            </ul>
          </section>

          <section className="chat">
            <h3>Chat & Guesses</h3>
            <ul className="messages-list">
              {messages.map((msg, i) => (
                <li key={i}>{msg}</li>
              ))}
            </ul>
            {!waiting && !isDrawer && (
              <form className="guess-form" onSubmit={sendGuess}>
                <input
                  value={guessInput}
                  onChange={(e) => setGuessInput(e.target.value)}
                  placeholder="Type your guess"
                  autoComplete="off"
                />
                <button type="submit">Guess</button>
              </form>
            )}
            {isDrawer && <p className="waiting-guess">Wait for guesses...</p>}
          </section>
        </aside>
      </main>
    </div>
  );
}

export default App;
