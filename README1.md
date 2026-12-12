# Real-Time Multiplayer Drawing & Guessing Game
> **Full-Stack Event-Driven Architecture | System Design & Technical Interview Preparation Guide**

[![Node.js](https://img.shields.io/badge/Node.js-v18+-68a063?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Express](https://img.shields.io/badge/Express-v5.1.0-000000?logo=express&logoColor=white)](https://expressjs.com/)
[![React](https://img.shields.io/badge/React-v19.1.1-61dafb?logo=react&logoColor=black)](https://react.dev/)
[![Socket.io](https://img.shields.io/badge/Socket.io-v4.8.1-010101?logo=socketdotio&logoColor=white)](https://socket.io/)
[![HTML5 Canvas](https://img.shields.io/badge/HTML5-Canvas%202D-E34F26?logo=html5&logoColor=white)](https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API)

---

## 📑 Table of Contents
1. [Project Motive & Purpose](#1-project-motive--purpose)
2. [System Architecture](#2-system-architecture)
   - [High-Level Architecture Diagram](#high-level-architecture-diagram)
   - [Authoritative Server Pattern](#authoritative-server-pattern)
   - [Network Protocol Stack & Lifecycle](#network-protocol-stack--lifecycle)
3. [Technology Stack & Architectural Trade-offs](#3-technology-stack--architectural-trade-offs)
   - [Tech Stack Overview](#tech-stack-overview)
   - [Why Each Technology Was Chosen](#why-each-technology-was-chosen)
   - [Protocol & Technology Comparison Matrix](#protocol--technology-comparison-matrix)
4. [Components Breakdown: How & Why Each Is Used](#4-components-breakdown-how--why-each-is-used)
   - [Backend Components (`server/index.js`)](#backend-components-serverindexjs)
   - [Frontend Components (`client/src/App.js`)](#frontend-components-clientsrcappjs)
   - [Component Rationale Matrix](#component-rationale-matrix)
5. [End-to-End Application Flow & Lifecycle](#5-end-to-end-application-flow--lifecycle)
   - [Complete Game Sequence Diagram](#complete-game-sequence-diagram)
   - [Drawing Coordinate Pipeline](#drawing-coordinate-pipeline)
   - [Round Progression & Edge-Case Lifecycle](#round-progression--edge-case-lifecycle)
6. [Core Technical Deep-Dives](#6-core-technical-deep-dives)
   - [Deep Dive 1: WebSocket Protocol Internals](#deep-dive-1-websocket-protocol-internals)
   - [Deep Dive 2: HTML5 Canvas 2D Rendering Engine](#deep-dive-2-html5-canvas-2d-rendering-engine)
   - [Deep Dive 3: React Performance Optimization (`useRef` vs `useState`)](#deep-dive-3-react-performance-optimization-useref-vs-usestate)
7. [Security, Cheating Prevention & Edge Cases](#7-security-cheating-prevention--edge-cases)
8. [Scalability & System Design (Interview Talking Points)](#8-scalability--system-design-interview-talking-points)
9. [Top 15 Technical Interview Questions & Answers](#9-top-15-technical-interview-questions--answers)
10. [Local Setup & Getting Started](#10-local-setup--getting-started)

---

## 1. Project Motive & Purpose

### The "Why" Behind Developing This Project
Modern web applications are moving from traditional **request-response (stateless HTTP)** paradigms toward **low-latency, real-time, event-driven distributed systems**. Collaborative tools (Figma, Miro), multiplayer games (Skribbl.io, Among Us), and live collaboration suites (Google Docs, Slack) require synchronization of shared state across multiple concurrent clients with sub-50ms latency.

This project was built to address and demonstrate solutions to four fundamental engineering challenges:

1. **Full-Duplex Bidirectional Communication**:
   - Eliminating the overhead of HTTP polling (which wastes network bandwidth on empty responses) by establishing persistent TCP pipelines via **WebSockets**.
2. **High-Frequency Raster Streaming (60 FPS Drawing Synchronization)**:
   - Capturing continuous mouse vectors on an HTML5 `<canvas>`, serializing coordinate vectors, and broadcasting them across distributed clients without lag or UI stutter.
3. **Authoritative Server State & Concurrency Control**:
   - Preventing client-side cheating (e.g., inspecting browser DOM or network payloads to discover the secret word) by maintaining room state, turn scheduling, and answer validation on the Node.js server.
4. **Front-End Render Throttling & Memory Optimization**:
   - Solving the classic React performance bottleneck: handling rapid mouse movements (up to 120+ events/sec) without causing catastrophic React virtual DOM re-render thrashing.

### Interview Pitch (Elevator Pitch)
> *"I built a real-time multiplayer drawing and guessing game inspired by Skribbl.io. The architecture utilizes an authoritative Node.js/Socket.io backend and a React/HTML5 Canvas frontend. It synchronizes 60 FPS drawing coordinate vectors across multiple clients using low-latency WebSockets, isolates game secrets on the server to prevent client-side inspection, and leverages React refs to decouple rapid mouse events from virtual DOM re-renders for butter-smooth 60fps rendering."*

---

## 2. System Architecture

### High-Level Architecture Diagram
The system uses a **Client-Server Hub-and-Spoke Topology** driven by an **Authoritative Server**. Clients do not communicate peer-to-peer (P2P); instead, all events pass through the centralized Node.js WebSocket engine for validation, state updates, and broadcast distribution.

```mermaid
graph TD
    subgraph Clients ["Client Layer (React 19 + HTML5 Canvas)"]
        A["Client A (Active Drawer)"]
        B["Client B (Guesser)"]
        C["Client C (Guesser)"]
    end

    subgraph Network ["Transport Layer"]
        WS["Full-Duplex TCP WebSocket Pipeline (Socket.io Protocol)"]
    end

    subgraph Backend ["Server Layer (Node.js + Express 5)"]
        Gateway["HTTP / WebSocket Gateway (server/index.js)"]
        StateEngine["Game State & Room Engine"]
        BroadcastEngine["Event Broadcasting Engine"]
        WordBank["Authoritative Word Dictionary"]
    end

    A -- "1. Mouse Coordinates {x, y}" --> WS
    WS --> Gateway
    Gateway --> BroadcastEngine
    BroadcastEngine -- "2. socket.broadcast.emit('drawing')" --> WS
    WS --> B
    WS --> C

    B -- "3. Guess String ('apple')" --> WS
    WS --> Gateway
    Gateway --> StateEngine
    StateEngine <--> WordBank
    StateEngine -- "4. Check Match & Award Points" --> StateEngine
    StateEngine --> BroadcastEngine
    BroadcastEngine -- "5. io.emit('gameState', updatedState)" --> WS
    WS --> A
    WS --> B
    WS --> C
```

### Authoritative Server Pattern
In multiplayer game engineering, there are two primary architectures:
1. **Peer-to-Peer (P2P / WebRTC)**: Clients broadcast coordinates directly to each other.
   - *Limitation*: Mesh networks scale poorly ($O(N^2)$ connections) and trust clients, making cheating trivial.
2. **Authoritative Server (Used Here)**:
   - The server is the single source of truth for:
     - Player registration and active connection list (`players`).
     - Turn-based rotation pointer (`drawerIndex`).
     - Secret word selection (`currentWord`).
     - Score increments and round resets (`scores`).
   - Clients are strictly "dumb terminals" that render the current state and capture user inputs.

### Network Protocol Stack & Lifecycle
```
[Client]                                                        [Server]
   |                                                                |
   | -------- HTTP GET /socket.io/?EIO=4&transport=polling -------> | (Initial Handshake)
   | <------- HTTP 200 OK (Handshake Response + SID) -------------- |
   |                                                                |
   | -------- HTTP GET /socket.io/?EIO=4&transport=websocket -----> | (Upgrade Request)
   |          Headers: Upgrade: websocket; Connection: Upgrade      |
   | <------- HTTP 101 Switching Protocols ------------------------ | (Upgrade Accepted)
   |                                                                |
   | ================== Persistent Full-Duplex TCP ================ |
   |                                                                |
   | <------- Ping Frame (Heartbeat) ------------------------------ |
   | -------- Pong Frame (Heartbeat Ack) -------------------------> |
   |                                                                |
   | -------- Event Frame: 'drawing' {x: 142, y: 310} ------------> |
   | <------- Event Frame: 'drawing' (Broadcast to others) -------- |
```

---

## 3. Technology Stack & Architectural Trade-offs

### Tech Stack Overview

| Layer | Technology | Version | Purpose in Project |
| :--- | :--- | :--- | :--- |
| **Frontend Framework** | [React](file:///d:/Projects/RMDG/Realtime_Multiplayer_Game/client/src/App.js) | `^19.1.1` | Component UI orchestration, declarative view state |
| **Graphics API** | [HTML5 Canvas 2D](file:///d:/Projects/RMDG/Realtime_Multiplayer_Game/client/src/App.js#L64-L75) | Native DOM API | High-performance bitmap graphics rendering |
| **Client Socket Client** | [Socket.io-client](file:///d:/Projects/RMDG/Realtime_Multiplayer_Game/client/package.json#L13) | `^4.8.1` | Manages persistent WebSocket connection & event streams |
| **Styling** | [Vanilla CSS3](file:///d:/Projects/RMDG/Realtime_Multiplayer_Game/client/src/App.css) | Native CSS | Custom flexbox layout, responsive canvas container |
| **Backend Runtime** | [Node.js](file:///d:/Projects/RMDG/Realtime_Multiplayer_Game/server/package.json) | `>= 18.0` | Asynchronous, non-blocking single-threaded I/O engine |
| **HTTP Framework** | [Express](file:///d:/Projects/RMDG/Realtime_Multiplayer_Game/server/package.json#L15) | `^5.1.0` | Base HTTP server scaffolding, static file & health check entry |
| **Realtime Engine** | [Socket.io Server](file:///d:/Projects/RMDG/Realtime_Multiplayer_Game/server/package.json#L16) | `^4.8.1` | Manages connection pools, room logic, and event broadcasts |
| **CORS Middleware** | [cors](file:///d:/Projects/RMDG/Realtime_Multiplayer_Game/server/package.json#L14) | `^2.8.5` | Configures Cross-Origin Resource Sharing for dev ports |

---

### Why Each Technology Was Chosen

#### 1. Why Socket.io instead of Native WebSockets (`ws`)?
- **Native WebSockets**:
  - Provide raw TCP streams; only transmit strings or ArrayBuffers.
  - Require manual JSON serialization/deserialization on every frame.
  - No built-in broadcasting helpers (must manually iterate over `wss.clients`).
  - No automatic reconnection logic; if Wi-Fi drops for 1 second, the connection is lost permanently unless custom retry backoff logic is written.
- **Socket.io Advantages**:
  - **Custom Event Multiplexing**: Send distinct events (`'drawing'`, `'guess'`, `'gameState'`) instead of inspecting a unified `message` handler with `switch(type)` statements.
  - **Selective Broadcasting**: `socket.broadcast.emit(...)` sends data to every connected peer except the sender in a single call.
  - **Built-in Reconnection**: Automatically handles reconnect attempts with exponential backoff.
  - **Fallback Transport**: If corporate firewalls or proxies block WebSocket upgrades, Socket.io seamlessly falls back to HTTP Long-Polling.

#### 2. Why HTML5 Canvas instead of SVG or DOM Elements?
- **SVG / DOM (`<svg><line .../></svg>`)**:
  - SVG uses **Retained Mode** graphics. Every stroke creates a new DOM element.
  - After drawing a complex sketch with 5,000 coordinate vectors, the browser must maintain 5,000 DOM nodes, recalculate CSS layouts, and manage memory trees.
  - Results in severe dropped frames and sluggish garbage collection spikes.
- **HTML5 Canvas 2D (`<canvas>`)**:
  - Canvas uses **Immediate Mode** rasterization.
  - Pixels are committed directly to a bitmap memory buffer; once a line is stroked, the browser does not retain references to the path points.
  - Handles continuous 60 FPS drawing with near-zero memory footprint overhead.

#### 3. Why Node.js & Express for the Backend?
- Real-time gaming servers are **I/O-bound**, not CPU-bound.
- Thread-per-request servers (like older Apache or traditional Java servlet containers) allocate a dedicated OS thread (1–2 MB RAM) per open socket. Holding 10,000 open connections would consume 10–20 GB of memory just for idle sockets.
- Node.js utilizes an **Event-Driven, Non-Blocking Event Loop** (`epoll` on Linux, `IOCP` on Windows). It can hold tens of thousands of idle or streaming WebSocket connections concurrently on a single lightweight thread.

#### 4. Why React 19 for the Frontend?
- Declarative UI binding for dynamic state: Player scores, chat messages, and game status headers update reactively when server events arrive.
- React's `useRef` hook provides a direct escape hatch from the virtual DOM, allowing direct manipulation of the `<canvas>` element without triggering UI re-renders.

---

### Protocol & Technology Comparison Matrix

| Protocol / Mechanism | Latency | Overhead / Payload | Directionality | Scalability for Real-Time Drawing |
| :--- | :--- | :--- | :--- | :--- |
| **HTTP Polling** | High (1-2s) | Huge (Full HTTP headers on every request) | Half-Duplex (Client pull only) | ❌ Unusable (Stuttering, high server load) |
| **HTTP Long-Polling** | Medium (200-500ms)| Large (Headers repeated on each comet cycle) | Half-Duplex (Emulated push) | ⚠️ Acceptable only as a fallback |
| **Server-Sent Events (SSE)**| Low (20-50ms) | Low | Simplex (Server -> Client only) | ❌ Half-solution (Client still needs HTTP for draw) |
| **WebSockets (Socket.io)** | **Ultra-Low (<20ms)**| **Tiny (2-byte frame header overhead)** | **Full-Duplex (Bi-directional simultaneous)** | ✅ **Optimal for Multiplayer Canvas Sync** |
| **WebRTC Data Channels** | Minimal (P2P UDP) | Minimal | Full-Duplex (Peer-to-Peer) | ⚠️ Overkill for turn games; complex mesh NAT traversal |

---

## 4. Components Breakdown: How & Why Each Is Used

### Backend Components (`server/index.js`)

#### 1. HTTP Server & Socket Gateway ([server/index.js:L1-L10](file:///d:/Projects/RMDG/Realtime_Multiplayer_Game/server/index.js#L1-L10))
- **How It Works**:
  ```javascript
  const app = express();
  const server = http.createServer(app);
  const io = new Server(server, { cors: { origin: '*' } });
  ```
  Wraps Express inside Node's native `http.createServer` and attaches the Socket.io server instance to listen on port `5000`.
- **Why It Is Used**: Socket.io needs direct access to the underlying HTTP server to intercept HTTP `Upgrade` headers during the WebSocket handshake.

#### 2. In-Memory Game State Store ([server/index.js:L12-L19](file:///d:/Projects/RMDG/Realtime_Multiplayer_Game/server/index.js#L12-L19))
- **Variables**:
  - `words`: Predefined dictionary of secret words (`['apple', 'banana', 'cat', 'dog', 'elephant', 'flower']`).
  - `players`: Array of active player descriptors `[{ id: socket.id, name: 'Alice' }]`.
  - `scores`: Hash map of socket ID to score tally `{ [socket.id]: 3 }`.
  - `drawerIndex`: Zero-based index tracking whose turn it is to draw.
  - `currentWord`: The active target word.
  - `waiting`: Boolean flag indicating if more players are required to start the match.
- **Why It Is Used**: Fast, zero-latency in-memory state manipulation. Eliminates database I/O latency from the critical path of real-time game loops.

#### 3. Round Scheduling Engine: `nextRound()` ([server/index.js:L21-L48](file:///d:/Projects/RMDG/Realtime_Multiplayer_Game/server/index.js#L21-L48))
- **How It Works**:
  1. Checks if `players.length < 2`. If true, sets `waiting = true`, resets `drawerId = null`, and emits `gameState`.
  2. Increments `drawerIndex = (drawerIndex + 1) % players.length` (Round-Robin turn scheduling).
  3. Picks a random word from `words`.
  4. Emits `clearCanvas` to all connected clients.
  5. Emits `gameState` with drawer details and the secret word.
- **Why It Is Used**: Enforces game rules authoritatively. Clients never decide when a round begins, who draws, or what the word is.

#### 4. Event Routing & Dispatcher ([server/index.js:L50-L92](file:///d:/Projects/RMDG/Realtime_Multiplayer_Game/server/index.js#L50-L92))
- **`setUsername`**: Handles onboarding. Registers player in `players`, initializes score to 0, and triggers `nextRound()`.
- **`drawing`**: Receives coordinate payloads `{ x, y }` from the active drawer and immediately calls `socket.broadcast.emit('drawing', data)` to relay them to all other players.
- **`guess`**: Validates chat submissions. Broadcasts all guesses to the room. If `guess.toLowerCase() === currentWord.toLowerCase()`, awards points, broadcasts an announcement, and advances to the next round.
- **`disconnect`**: Cleans up disconnected sockets, adjusts the `drawerIndex` pointer to prevent out-of-bounds indexing, and triggers `nextRound()` to handle room changes.

---

### Frontend Components (`client/src/App.js`)

#### 1. Onboarding Gatekeeper: `username-prompt` ([client/src/App.js:L129-L140](file:///d:/Projects/RMDG/Realtime_Multiplayer_Game/client/src/App.js#L129-L140))
- **How It Works**: Controlled text input conditionally rendered when `hasJoined === false`. Submits name via `socket.emit('setUsername', username)` and switches view.
- **Why It Is Used**: Prevents anonymous connections from participating before identifying themselves and prevents socket listener initialization before user consent.

#### 2. HTML5 Canvas Surface & Virtual DOM Decoupling ([client/src/App.js:L22-L24](file:///d:/Projects/RMDG/Realtime_Multiplayer_Game/client/src/App.js#L22-L24), [L64-L116](file:///d:/Projects/RMDG/Realtime_Multiplayer_Game/client/src/App.js#L64-L116))
- **How It Works**:
  - `canvasRef`: Points to the `<canvas>` DOM node.
  - `ctxRef`: Stores the 2D rendering context (`CanvasRenderingContext2D`).
  - `drawing`: Mutable ref (`useRef(false)`) tracking mouse drag state.
- **Why It Is Used**: High-frequency mouse drag events fire up to 120 times per second. Storing `isDrawing` in standard React `useState` would trigger 120 full component re-renders per second, causing severe frame drops. `useRef` updates synchronously without triggering re-renders.

#### 3. Synchronized Scoreboard Sidebar ([client/src/App.js:L170-L179](file:///d:/Projects/RMDG/Realtime_Multiplayer_Game/client/src/App.js#L170-L179))
- **How It Works**: Renders the `players` array. Cross-references `scores[p.id]` and dynamically applies the `.you` CSS class if `p.id === socket.id`.
- **Why It Is Used**: Provides real-time visual feedback on leaderboard standings and lets the user know which socket session belongs to them.

#### 4. Real-Time Chat & Guessing Console ([client/src/App.js:L181-L200](file:///d:/Projects/RMDG/Realtime_Multiplayer_Game/client/src/App.js#L181-L200))
- **How It Works**:
  - Renders the chronological list of guesses and system announcements.
  - Dynamically hides the guess input form if `isDrawer === true` or if `waiting === true`.
- **Why It Is Used**: Prevents the drawer from guessing their own word and provides a unified interaction feed for player guesses and score announcements.

---

### Component Rationale Matrix

| Component / Hook | Mechanism / Implementation | Why It Was Chosen | What Happens If Removed |
| :--- | :--- | :--- | :--- |
| **`useRef(canvasRef)`** | Direct DOM reference | Allows JavaScript Canvas API calls (`getContext('2d')`) | Cannot draw; React has no native canvas drawing abstraction |
| **`useRef(drawing)`** | Mutable ref flag | Tracks mouse drag state without re-rendering | `useState` causes 120 re-renders/sec, leading to lag and frame drops |
| **`useRef(ctxRef)`** | Persisted 2D Context | Caches drawing context across render cycles | Context would be re-queried on every frame, degrading performance |
| **`socket.broadcast.emit`**| Server-side exclusion | Sends draw coordinates to everyone *except* the sender | The drawer receives an echo of their own stroke, causing double draws |
| **`getBoundingClientRect()`**| Relative coordinate math | Normalizes mouse screen position to canvas internal resolution | Drawing strokes appear offset from the actual cursor position |
| **`ctx.beginPath()`** | Path buffer reset | Flushes old coordinate buffers before starting new stroke | `stroke()` re-draws all past lines, causing severe visual bugs and memory leaks |

---

## 5. End-to-End Application Flow & Lifecycle

### Complete Game Sequence Diagram

```mermaid
sequenceDiagram
    autonumber
    actor Alice as Client A (Drawer)
    participant S as Authoritative Server
    actor Bob as Client B (Guesser)

    Note over Alice, Bob: Phase 1: Onboarding & Connection
    Alice->>S: WebSocket Connect (HTTP 101 Upgrade)
    Bob->>S: WebSocket Connect (HTTP 101 Upgrade)
    Alice->>S: socket.emit('setUsername', 'Alice')
    S->>Alice: socket.emit('gameState', { waiting: true })
    Bob->>S: socket.emit('setUsername', 'Bob')
    Note over S: Total Players >= 2 -> Trigger nextRound()

    Note over Alice, Bob: Phase 2: Round Initialization
    S->>S: Pick Word ("elephant"), drawerIndex = 0
    S->>Alice: io.emit('clearCanvas')
    S->>Bob: io.emit('clearCanvas')
    S->>Alice: io.emit('gameState', { drawerId: 'Alice', word: 'elephant', waiting: false })
    S->>Bob: io.emit('gameState', { drawerId: 'Alice', word: 'elephant' (Filtered/Hidden in UI), waiting: false })
    Note over Alice: UI reveals word: "elephant"
    Note over Bob: UI masks word, enables Guess input

    Note over Alice, Bob: Phase 3: Real-Time Vector Streaming
    Alice->>Alice: onMouseDown -> startDrawing()
    loop 60 FPS Drawing Loop
        Alice->>Alice: ctx.lineTo(x, y); ctx.stroke();
        Alice->>S: socket.emit('drawing', { x: 120, y: 84 })
        S->>Bob: socket.broadcast.emit('drawing', { x: 120, y: 84 })
        Bob->>Bob: ctx.lineTo(120, 84); ctx.stroke();
    end
    Alice->>Alice: onMouseUp -> finishDrawing() -> ctx.beginPath()

    Note over Alice, Bob: Phase 4: Guess Validation & Scoring
    Bob->>S: socket.emit('guess', 'dog')
    S->>Alice: io.emit('message', 'Bob guesses: dog')
    S->>Bob: io.emit('message', 'Bob guesses: dog')

    Bob->>S: socket.emit('guess', 'elephant')
    Note over S: Match Detected! (elephant == elephant)
    S->>S: scores['Bob'] += 1
    S->>Alice: io.emit('message', '🎉 Bob guessed correctly!')
    S->>Bob: io.emit('message', '🎉 Bob guessed correctly!')

    Note over Alice, Bob: Phase 5: Automatic Turn Handover
    S->>S: drawerIndex = (0 + 1) % 2 = 1 (Bob's Turn)
    S->>Alice: io.emit('clearCanvas')
    S->>Bob: io.emit('clearCanvas')
    S->>Alice: io.emit('gameState', { drawerId: 'Bob', word: 'cat' })
    S->>Bob: io.emit('gameState', { drawerId: 'Bob', word: 'cat' })
    Note over Bob: Bob is now Drawer!
    Note over Alice: Alice is now Guesser!
```

---

### Drawing Coordinate Pipeline

```
[User drags mouse at screen (540px, 320px)]
                   │
                   ▼
[e.clientX, e.clientY relative to viewport]
                   │
                   ▼
[Subtract canvas.getBoundingClientRect().left & top]
                   │
                   ▼
[Normalized Canvas Coordinates: x = 140, y = 92]
                   │
        ┌──────────┴──────────┐
        ▼                     ▼
[Local Canvas Paint]   [Socket.io Transmission]
ctx.lineTo(x, y);      socket.emit('drawing', {x, y})
ctx.stroke();                 │
                              ▼
                       [Node.js Server: socket.broadcast.emit]
                              │
                              ▼
                       [Guesser Client: socket.on('drawing')]
                       ctx.lineTo(x, y);
                       ctx.stroke();
```

---

## 6. Core Technical Deep-Dives

### Deep Dive 1: WebSocket Protocol Internals

#### 1. Handshake & Switching Protocols
WebSockets begin as an HTTP request to ensure compatibility with standard web infrastructure, firewalls, and proxies:
- **Client Request**:
  ```http
  GET /socket.io/?EIO=4&transport=websocket HTTP/1.1
  Host: localhost:5000
  Upgrade: websocket
  Connection: Upgrade
  Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==
  Sec-WebSocket-Version: 13
  ```
- **Server Response**:
  ```http
  HTTP/1.1 101 Switching Protocols
  Upgrade: websocket
  Connection: Upgrade
  Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo=
  ```
After the `101 Switching Protocols` handshake, the TCP connection remains open, and the protocol shifts from HTTP to raw WebSocket data frames.

#### 2. Frame Architecture & Low Overhead
- Standard HTTP requests include 500–1000 bytes of headers (Cookies, User-Agent, Accept, etc.) on **every single message**.
- WebSocket frames use a compact binary header as small as **2 bytes** for small payloads:
  - `FIN` (1 bit): Indicates if this is the final fragment.
  - `Opcode` (4 bits): Defines payload type (`0x1` text, `0x2` binary, `0x8` close, `0x9` ping, `0xA` pong).
  - `Payload Length` (7 bits, 16 bits, or 64 bits).
  - `Masking Key` (4 bytes from client to server).
This minimal framing overhead is what enables streaming coordinates at 60 FPS without saturating network bandwidth.

#### 3. Heartbeats & Zombie Socket Pruning
- If a client loses internet connectivity abruptly (e.g., closing a laptop lid or walking out of Wi-Fi range), standard TCP connections do not immediately close. This creates a **zombie connection**.
- Socket.io prevents resource leaks using an automated **Ping/Pong heartbeat protocol**:
  - The server periodically sends a `Ping` packet.
  - The client must respond with a `Pong` within a configured timeout window.
  - If the timeout expires without a response, the server forcefully closes the socket, triggers the `disconnect` event, cleans up `players` and `scores`, and advances the game round.

---

### Deep Dive 2: HTML5 Canvas 2D Rendering Engine

#### 1. Canvas Coordinate Transformation
A common bug in browser-based drawing tools is offset strokes caused by page scrolling or CSS margins. We resolve this by converting viewport coordinates to canvas-local coordinates:
```javascript
const canvas = canvasRef.current;
const rect = canvas.getBoundingClientRect();
const x = e.clientX - rect.left;
const y = e.clientY - rect.top;
```
- `e.clientX / Y`: Absolute coordinates relative to the browser viewport.
- `rect.left / top`: Bounding rectangle offset of the canvas element.
- `x / y`: Accurate pixel coordinates matching the canvas's internal 700x500 coordinate space.

#### 2. Path Accumulator Mechanics: The Importance of `beginPath()`
```javascript
ctxRef.current.lineTo(x, y);
ctxRef.current.stroke();
ctxRef.current.beginPath(); // <-- CRITICAL!
ctxRef.current.moveTo(x, y);
```
- **Why this is critical**: The Canvas 2D context operates as a state machine. It maintains a cumulative list of sub-paths.
- If you call `stroke()` without calling `beginPath()`, the canvas will **re-stroke every single coordinate drawn since the session started**.
- By event #500, every single frame will re-calculate and re-paint 500 past lines. This causes progressive lag and creates visual artifacts connecting disconnected lines across mouse lifts.

---

### Deep Dive 3: React Performance Optimization (`useRef` vs `useState`)

In React, calling a `useState` setter schedules a virtual DOM reconciliation and component re-render:

```javascript
// ❌ WRONG PATTERN:
const [isDrawing, setIsDrawing] = useState(false);
const handleMouseMove = (e) => {
  if (!isDrawing) return;
  // This triggers a React re-render 60-120 times every second!
};
```

```javascript
// ✅ OPTIMAL PATTERN (Used in this project):
const drawing = useRef(false);
const handleMouseMove = (e) => {
  if (!drawing.current) return;
  // ZERO React re-renders! Runs purely in browser JS runtime at 60 FPS.
};
```

- **`useRef`**: Holds a mutable reference that persists across renders without triggering a re-render when modified.
- **Result**: The drawing loop runs at native 60 FPS with zero virtual DOM overhead, while React only re-renders when actual game state changes occur (new guess, player join, score update).

---

## 7. Security, Cheating Prevention & Edge Cases

### 1. Secret Word Isolation (Information Leakage Prevention)
- **Vulnerability**: If the server sends `{ word: "elephant" }` to all clients and relies on CSS or React to hide it on guessers' screens, any user can open Chrome DevTools, inspect the WebSocket frame or React state, and see the answer immediately.
- **Current Mitigation**:
  - In [client/src/App.js:L44](file:///d:/Projects/RMDG/Realtime_Multiplayer_Game/client/src/App.js#L44), the client masks the word: `setWordToDraw(socket.id === drawerId ? word : '')`.
- **Production Hardening (Recommended Next Step)**:
  - The server should never send the `word` property to non-drawer sockets.
  ```javascript
  // Server-side hardening:
  players.forEach((p) => {
    io.to(p.id).emit('gameState', {
      ...sharedState,
      word: p.id === drawer.id ? currentWord : null, // Zero client exposure
    });
  });
  ```

### 2. Disconnection & Pointer Adjustment
If a drawer leaves midway through their turn, the game must not freeze:
```javascript
// server/index.js
socket.on('disconnect', () => {
  players = players.filter((p) => p.id !== socket.id);
  delete scores[socket.id];
  if (drawerIndex >= players.length) {
    drawerIndex = 0; // Wrap around safely
  }
  nextRound(); // Automatically assign new drawer or pause if < 2 players
});
```

### 3. Chat XSS Protection
React automatically escapes string values rendered inside JSX (`<li>{msg}</li>`), preventing stored cross-site scripting (XSS) attacks through malicious chat input (e.g., `<script>alert(1)</script>`).

---

## 8. Scalability & System Design (Interview Talking Points)

During technical interviews, you will often be asked: *"How would you scale this application from a local prototype to 100,000 concurrent players?"*

Here is the system design roadmap:

```mermaid
graph TD
    subgraph LoadBalancer ["Layer 4 / Layer 7 Load Balancers"]
        ALB["AWS ALB / NGINX (Sticky Sessions / IP Hash)"]
    end

    subgraph AppCluster ["Horizontally Scaled Node.js Servers"]
        S1["Server Instance 1 (Node.js)"]
        S2["Server Instance 2 (Node.js)"]
        S3["Server Instance 3 (Node.js)"]
    end

    subgraph Backplane ["State & Messaging Backplane"]
        RedisPubSub["Redis Pub/Sub (Socket.io Redis Adapter)"]
        RedisCache["Redis Cluster (Distributed Room State & Sessions)"]
    end

    ALB --> S1
    ALB --> S2
    ALB --> S3

    S1 <--> RedisPubSub
    S2 <--> RedisPubSub
    S3 <--> RedisPubSub

    S1 <--> RedisCache
    S2 <--> RedisCache
    S3 <--> RedisCache
```

### 1. Horizontal Scaling with Socket.io Redis Adapter
- **The Problem**: A single Node.js process is constrained by memory and CPU cores. If Client A is connected to Server 1 and Client B is connected to Server 2, Server 1 cannot emit a message to Client B across process memory boundaries.
- **The Solution**: Attach the `@socket.io/redis-adapter`. When Server 1 emits a message, it publishes it to a Redis Pub/Sub channel. Server 2 receives the Redis broadcast and delivers it to Client B.

### 2. Room Partitioning (`socket.join`)
- **The Problem**: Currently, all players share a single global room.
- **The Solution**: Use Socket.io Rooms. When a user creates or joins a match, assign them to a room ID:
  ```javascript
  socket.join(`room_${roomId}`);
  io.to(`room_${roomId}`).emit('drawing', data);
  ```

### 3. Sticky Sessions (Session Affinity)
- During the initial HTTP polling-to-WebSocket upgrade handshake, multiple HTTP requests are sent before the persistent connection is established.
- The load balancer (NGINX/AWS ALB) must use **Cookie-based Sticky Sessions** or **IP Hashing** so that all handshake requests from a client route to the exact same server instance.

### 4. Vector Compression & Throttling
- Emitting raw mouse coordinates on every `mousemove` can saturate mobile networks.
- **Optimizations**:
  - **Throttling**: Limit coordinate emissions to 30–60 updates per second using requestAnimationFrame or a throttle utility.
  - **Delta Compression**: Instead of sending absolute coordinates `{ x: 504, y: 312 }`, send deltas `{ dx: 2, dy: -1 }`.
  - **Binary Serialization**: Encode coordinates into a compact 4-byte `Uint16Array` buffer instead of JSON strings.

---

## 9. Top 15 Technical Interview Questions & Answers

### Q1: Why did you choose WebSockets over HTTP Long-Polling for this game?
**Answer**:
> *"HTTP is a request-response, half-duplex protocol. Drawing requires continuous streaming of 30 to 60 coordinate updates per second. With HTTP polling, each update requires an independent TCP handshake (or keep-alive reuse) and 500–1000 bytes of HTTP headers, introducing substantial overhead and latency spikes. WebSockets establish a single persistent TCP connection via an initial HTTP 101 Upgrade, reducing subsequent frame headers to as little as 2 bytes, which enables real-time, low-latency, full-duplex streaming."*

---

### Q2: What is the difference between `socket.emit`, `socket.broadcast.emit`, and `io.emit`?
**Answer**:
> - `socket.emit(event, data)`: Sends the event **only** to the socket client that initiated the connection.
> - `socket.broadcast.emit(event, data)`: Sends the event to **every connected client except** the sender. We use this for drawing coordinates so the drawer doesn't re-render an echo of their own stroke.
> - `io.emit(event, data)`: Sends the event to **all connected clients**, including the sender. We use this for chat messages, score updates, and `clearCanvas` events.

---

### Q3: Why did you use `useRef` instead of `useState` for tracking the mouse drawing flag?
**Answer**:
> *"In React, calling `useState` triggers component re-renders and virtual DOM diffing. Mouse movement events fire up to 120 times per second during drawing. Triggering 120 re-renders per second degrades browser performance and causes dropped frames. `useRef` provides a mutable reference container that updates synchronously without triggering re-renders, letting the drawing loop run at native 60 FPS while keeping React focused on UI updates like scores and chat."*

---

### Q4: What happens if a player disconnects unexpectedly? How does the server handle it?
**Answer**:
> *"Socket.io maintains a ping/pong heartbeat. If a client terminates ungracefully, the server detects the heartbeat timeout and fires the `disconnect` event. In our disconnect handler, the player is removed from the `players` array and `scores` map. We then check if the `drawerIndex` is out of bounds, adjust it, and invoke `nextRound()`. If fewer than two players remain, the game pauses in a 'waiting' state until new players join."*

---

### Q5: Why is `beginPath()` necessary when handling canvas strokes?
**Answer**:
> *"The HTML5 Canvas 2D context operates as a state machine with a path accumulator. When you call `lineTo(x, y)` followed by `stroke()`, it renders all sub-paths currently in the accumulator. If you don't call `beginPath()` to reset the path buffer, calling `stroke()` will re-draw every line drawn since the canvas was initialized. This leads to severe CPU/GPU overhead and draws unwanted lines connecting separate mouse strokes."*

---

### Q6: How does the application prevent guessers from cheating by inspecting network traffic?
**Answer**:
> *"In our architecture, the server is authoritative. Guess verification is evaluated server-side by comparing incoming guess strings against `currentWord`. To prevent clients from inspecting network traffic to see the secret word, the word is masked so only the active drawer receives it. In production, this can be further hardened by omitting the word field entirely from the payload sent to guessers."*

---

### Q7: Why use HTML5 Canvas instead of SVG for the drawing surface?
**Answer**:
> *"SVG uses retained-mode graphics where each stroke is added as an individual DOM element (`<path>` or `<line>`). Over a full drawing session, thousands of DOM nodes would be created, increasing memory usage and triggering browser reflows. HTML5 Canvas uses immediate-mode rasterization, drawing directly to a pixel buffer. Once pixels are drawn, no DOM nodes are retained, keeping memory usage constant and performance high regardless of drawing complexity."*

---

### Q8: What is the purpose of `getBoundingClientRect()` in the coordinate calculation?
**Answer**:
> *"Mouse events report coordinates relative to the browser viewport (`e.clientX`, `e.clientY`). If the canvas has CSS margins, padding, or headers above it, raw viewport coordinates will be offset from the canvas's internal coordinate grid. `canvas.getBoundingClientRect()` returns the canvas's exact bounding position on the screen. Subtracting `rect.left` and `rect.top` translates viewport coordinates into local canvas coordinates."*

---

### Q9: How would you scale this application horizontally across multiple server instances?
**Answer**:
> *"By default, Socket.io manages connections in memory on a single process. To scale horizontally across multiple instances:
> 1. Use the `@socket.io/redis-adapter` so instances share events through Redis Pub/Sub.
> 2. Move game state and room metadata into a shared Redis cache.
> 3. Configure the load balancer (NGINX/ALB) with sticky sessions (session affinity) so the initial HTTP polling-to-WebSocket upgrade handshake routes to the same server instance."*

---

### Q10: How do you handle network latency and packet jitter in real-time drawing?
**Answer**:
> *"Under high network jitter, drawing coordinates can arrive in uneven batches, resulting in jagged lines. We can improve this with:
> 1. **Client-side interpolation**: Use quadratic Bezier curves (`quadraticCurveTo`) to smooth out received coordinate points.
> 2. **Delta compression**: Transmit relative coordinate offsets instead of full coordinate objects.
> 3. **Fixed tick rate**: Buffer coordinates locally and transmit them at a consistent tick rate (e.g., 30–60 Hz) rather than on every raw mouse event."*

---

### Q11: What is the role of Node.js's event loop in handling high-concurrency WebSocket connections?
**Answer**:
> *"Node.js operates on a single-threaded, non-blocking event loop backed by `libuv`. Unlike multi-threaded servers that assign a dedicated thread per connection, Node.js registers open socket file descriptors with kernel event notification systems (`epoll` on Linux, `IOCP` on Windows). Sockets consume minimal memory when idle, and the event loop only executes callbacks when data arrives on the network interface, allowing a single Node instance to handle thousands of concurrent WebSocket connections."*

---

### Q12: Why wrap the Express app in `http.createServer(app)` instead of using `app.listen()`?
**Answer**:
> *"When creating a Socket.io server, the `Server` constructor requires access to the underlying Node.js HTTP server instance: `new Server(server)`. While `app.listen()` creates an HTTP server under the hood, it doesn't expose the instance directly before starting. Explicitly creating the server with `http.createServer(app)` allows us to attach both Express (for HTTP routing) and Socket.io (for WebSocket upgrade handling) to the same network port."*

---

### Q13: How do you prevent event listener memory leaks in React with WebSockets?
**Answer**:
> *"In React's `useEffect`, registering socket listeners like `socket.on('gameState', ...)` attaches callbacks to the persistent socket instance. If the component re-renders or unmounts without removing these listeners, duplicate callbacks accumulate, causing memory leaks and repeated event handling. We prevent this by returning a cleanup function from `useEffect` that calls `socket.off('eventName')` for each registered listener."*

---

### Q14: How does round-robin turn scheduling work on the server?
**Answer**:
> *"Turn rotation uses the modulo operator: `drawerIndex = (drawerIndex + 1) % players.length`. This advances the pointer to the next player and wraps back to zero after the last player. If a player disconnects, we filter them from the array and check if `drawerIndex >= players.length`. If so, we reset `drawerIndex = 0` to prevent index-out-of-bounds errors before starting the next round."*

---

### Q15: How can you protect the chat and guess inputs from XSS and injection attacks?
**Answer**:
> *"1. **React JSX auto-escaping**: React automatically escapes text rendered in JSX, treating potential HTML tags (like `<script>`) as plain strings.
> 2. **Server-side validation**: Trim and sanitize input strings on the server, enforcing a maximum length (e.g., 50 characters) and rejecting non-alphanumeric characters for word guesses.
> 3. **Rate limiting**: Implement server-side message rate limiting to prevent spam and socket buffer overflow."*

---

## 10. Local Setup & Getting Started

### Prerequisites
- [Node.js](https://nodejs.org/) (v16.0.0 or higher recommended)
- `npm` (v8.0.0 or higher)

### Installation & Execution

#### 1. Clone the Repository
```bash
git clone https://github.com/IjazMohamed63/Realtime_Multiplayer_Game.git
cd Realtime_Multiplayer_Game
```

#### 2. Start the Backend Server
```bash
cd server
npm install
node index.js
```
*The server will start on `http://localhost:5000`.*

#### 3. Start the React Frontend Client
Open a new terminal window:
```bash
cd client
npm install
npm start
```
*The client will start on `http://localhost:3000`.*

#### 4. Testing Multiplayer Locally
1. Open `http://localhost:3000` in a browser window and join as **Player 1**.
2. Open an Incognito/Private window (or a different browser like Chrome and Firefox) and navigate to `http://localhost:3000`.
3. Join as **Player 2**.
4. Once both players join, the waiting screen will dismiss, assigning one player as the drawer and the other as the guesser.

---

### Repository File Structure
```
Realtime_Multiplayer_Game/
├── client/                     # React 19 Frontend
│   ├── public/                 # HTML5 template & favicon
│   ├── src/
│   │   ├── App.css             # Responsive styling & layout
│   │   ├── App.js              # Game logic, Canvas manager & Socket handlers
│   │   ├── index.css           # Global typography & resets
│   │   └── index.js            # React root mount
│   ├── package.json            # Client dependencies (React, Socket.io-client)
│   └── README.md
├── server/                     # Node.js + Express Backend
│   ├── index.js                # Authoritative Game Engine & Socket Gateway
│   └── package.json            # Server dependencies (Express, Socket.io, Cors)
└── README.md                   # Complete Technical Documentation & Interview Guide
```
