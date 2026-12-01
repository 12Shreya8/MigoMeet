import express from "express"
import "dotenv/config";
import cors from "cors";
import http from "http";
import cookieParser from "cookie-parser";
import { initDB } from "./config/db.js";
import { clerkMiddleware } from '@clerk/express'
import { handledClerkWebhook } from "./controllers/webhookController.js";
import meetingRouter from "./routes/meetingRoutes.js";
import { Server } from "socket.io";
import { setupSocketIO } from "./socket.js";

const app = express();
const server = http.createServer(app)

const allowedOrigins = (process.env.ORIGINS || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
app.use(cors({ origin: allowedOrigins, credentials: true }))
app.use(cookieParser())

app.use("/api/clerk", express.raw({type: "application/json"}), handledClerkWebhook)
app.use(express.json())
app.use(clerkMiddleware())

app.get("/", (req, res)=> res.send("API is Live"))
app.use("/api/meetings", meetingRouter)

const io = new Server(server, {
    cors: {origin: allowedOrigins, credentials: true}
})

setupSocketIO(io, { allowedOrigins })

//centralized error handler
app.use((err, _req, res, _next)=>{
    console.error(`[Error] ${err.message}`);
    res.status(500).json({error: err.message});
})

const port = process.env.PORT || 3000;

async function startServer() {
    await initDB();
    server.listen(port, () => {
        console.log(`Server is running at http://localhost:${port}`);
    });
}

startServer().catch((error) => {
    console.error("Failed to initialize the server:", error);
    process.exitCode = 1;
});
