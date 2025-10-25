# Node Keepalive Gateway

## Overview
The Node Keepalive Gateway is a lightweight gateway designed to manage WebSocket, HTTP, and gRPC connections with features such as keep-alives, ephemeral job scheduling, session persistence, event-driven execution, and resource management.

## Features
- **WebSocket/HTTP/gRPC Keep-Alives**: Ensures persistent connections for clients.
- **Ephemeral Job Scheduling**: Manages temporary jobs using a job queue.
- **Session Persistence**: Stores session data using various adapters (in-memory or Redis).
- **Event-Driven Execution**: Triggers jobs based on events and notifications.
- **Resource Management**: Allocates resources efficiently, including managing Chromium processes.

## Project Structure
```
node-keepalive-gateway
├── src
│   ├── app.ts
│   ├── scripts
│   │   └── openLink.ts
│   ├── server
│   │   ├── httpServer.ts
│   │   ├── wsServer.ts
│   │   └── grpcServer.ts
│   ├── gateway
│   │   ├── keepaliveManager.ts
│   │   ├── connectionRegistry.ts
│   │   └── healthCheck.ts
│   ├── scheduler
│   │   ├── jobQueue.ts
│   │   └── scheduler.ts
│   ├── sessions
│   │   ├── sessionStore.ts
│   │   └── adapters
│   │       ├── memoryAdapter.ts
│   │       └── redisAdapter.ts
│   ├── events
│   │   ├── eventBus.ts
│   │   └── handlers
│   │       └── index.ts
│   ├── resources
│   │   ├── resourceManager.ts
│   │   └── rateLimiter.ts
│   └── types
│       └── index.ts
├── proto
│   └── gateway.proto
├── package.json
├── tsconfig.json
├── .gitignore
└── README.md
```

## Installation
To install the project dependencies, run:
```
npm install
```

## Usage
To start the application, run:
```
npm start
```

## Contributing
Contributions are welcome! Please open an issue or submit a pull request for any enhancements or bug fixes.

## License
This project is licensed under the MIT License.

```
pnpm exec ts-node src/scripts/openMany.ts \
  --count=100 \
  --accounts-file=accounts.json \
  --use-contexts=true \
  --browsers-per-process=50 \
  --headless=true \
  --block-media=true
```