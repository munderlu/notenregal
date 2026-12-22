// backend/src/app.js
import express from "express";
import cookieParser from "cookie-parser";
import { requireAuth } from "./auth.js";
import { authRouter } from "./routes/auth_routes.js";
import { songsRouter } from "./routes/song_routes.js";
import { sammlungsRouter } from "./routes/sammlung_routes.js";
import { notenRouter } from "./routes/noten_routes.js";
import { notizenRouter } from "./routes/notizen_routes.js";
import { linksRouter } from "./routes/links_routes.js";
import { setlistRouter } from "./routes/setlist_routes.js";
import { freigabenRouter, publicFreigabenRouter } from "./routes/freigaben_routes.js";

export const app = express();

app.use(express.json());
app.use(cookieParser());

// Öffentliche Routen
app.get("/api/health", (req, res) => {
    res.json({ status: "ok" });
});

app.use("/api/auth", authRouter);
app.use("/api/freigaben", publicFreigabenRouter);

// Ab hier nur für angemeldete Nutzer
app.use(requireAuth);

app.use("/api/freigaben", freigabenRouter);
app.use("/api/songs", songsRouter);
app.use("/api/sammlungen", sammlungsRouter);
app.use("/api/noten", notenRouter);
app.use("/api/notizen", notizenRouter);
app.use("/api/links", linksRouter);
app.use("/api/setlisten", setlistRouter);
