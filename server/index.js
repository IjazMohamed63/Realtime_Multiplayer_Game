const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*" },
});

// Words to draw
const words = ["apple", "banana", "cat", "dog", "elephant", "flower"];

let players = [];
let scores = {};
let drawerIndex = 0;
let currentWord = "";
let waiting = true;

function nextRound() {
  if (players.length < 2) {
    waiting = true;
    io.emit("gameState", {
      players,
      scores,
      drawerId: null,
      drawerName: null,
      word: "",
      waiting,
    });
    return;
  }
  waiting = false;
  drawerIndex = (drawerIndex + 1) % players.length;
  currentWord = words[Math.floor(Math.random() * words.length)];
  const drawer = players[drawerIndex];

  io.emit("clearCanvas");
  io.emit("gameState", {
    players,
    scores,
    drawerId: drawer.id,
    drawerName: drawer.name,
    word: currentWord,
    waiting,
  });
}

io.on("connection", (socket) => {
  console.log(`User connected: ${socket.id}`);

  socket.on("setUsername", (name) => {
    if (!players.find((p) => p.id === socket.id)) {
      players.push({ id: socket.id, name });
      scores[socket.id] = 0;
      console.log(`User joined: ${name}`);
      nextRound();
    }
  });

  socket.on("drawing", (data) => {
    // Relay drawing data to all except drawer
    socket.broadcast.emit("drawing", data);
  });

  socket.on("guess", (guess) => {
    const player = players.find((p) => p.id === socket.id);
    if (!player) return;

    io.emit("message", `${player.name} guesses: ${guess}`);

    if (!waiting && guess.toLowerCase() === currentWord.toLowerCase()) {
      // Correct guess!
      scores[socket.id] = (scores[socket.id] || 0) + 1;
      io.emit(
        "message",
        `🎉 ${player.name} guessed correctly! The word was "${currentWord}".`,
      );

      nextRound();
    }
  });

  socket.on("disconnect", () => {
    players = players.filter((p) => p.id !== socket.id);
    delete scores[socket.id];
    console.log(`User disconnected: ${socket.id}`);
    // Adjust drawerIndex if needed
    if (drawerIndex >= players.length) {
      drawerIndex = 0;
    }
    nextRound();
  });
});
const PORT = process.env.PORT || 5000;
app.use(express.static(path.join(__dirname, "../client/build")));

// React SPA fallback
app.use((req, res, next) => {
  if (req.method !== "GET" || req.path.startsWith("/socket.io/")) {
    return next();
  }
  res.sendFile(path.join(__dirname, "../client/build", "index.html"));
});

server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
