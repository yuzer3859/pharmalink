-- Work 177: consultations (module-12 §8). One session per appointment, one participant row per
-- person, ordered chat, and note versions unique per session.
CREATE UNIQUE INDEX "consultation_sessions_appointmentId_key" ON "consultation_sessions" ("appointmentId");
CREATE UNIQUE INDEX "session_participants_sessionId_userId_key" ON "session_participants" ("sessionId", "userId");
CREATE INDEX "chat_messages_sessionId_sentAt_idx" ON "chat_messages" ("sessionId", "sentAt");
CREATE UNIQUE INDEX "consultation_notes_sessionId_version_key" ON "consultation_notes" ("sessionId", "version");
