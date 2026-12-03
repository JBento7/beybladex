-- Saved decks (docs/DECKS.md). Additive only: no Beyblade, registration,
-- result or the old featured columns (User.featuredBey1..3) is changed or removed.

CREATE TABLE IF NOT EXISTS "SavedDeck" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SavedDeck_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "SavedDeck_userId_updatedAt_idx" ON "SavedDeck"("userId", "updatedAt");
DO $$ BEGIN
  ALTER TABLE "SavedDeck" ADD CONSTRAINT "SavedDeck_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "SavedDeckItem" (
    "id" TEXT NOT NULL,
    "deckId" TEXT NOT NULL,
    "beybladeId" TEXT,
    "label" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'MAIN',
    CONSTRAINT "SavedDeckItem_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "SavedDeckItem_deckId_beybladeId_key" ON "SavedDeckItem"("deckId", "beybladeId");
CREATE INDEX IF NOT EXISTS "SavedDeckItem_beybladeId_idx" ON "SavedDeckItem"("beybladeId");
DO $$ BEGIN
  ALTER TABLE "SavedDeckItem" ADD CONSTRAINT "SavedDeckItem_deckId_fkey" FOREIGN KEY ("deckId") REFERENCES "SavedDeck"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "SavedDeckItem" ADD CONSTRAINT "SavedDeckItem_beybladeId_fkey" FOREIGN KEY ("beybladeId") REFERENCES "Beyblade"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "featuredDeckId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "User_featuredDeckId_key" ON "User"("featuredDeckId");
DO $$ BEGIN
  ALTER TABLE "User" ADD CONSTRAINT "User_featuredDeckId_fkey" FOREIGN KEY ("featuredDeckId") REFERENCES "SavedDeck"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "TournamentParticipant" ADD COLUMN IF NOT EXISTS "deckSource" TEXT;
ALTER TABLE "TournamentParticipant" ADD COLUMN IF NOT EXISTS "deckSourceId" TEXT;
ALTER TABLE "TournamentParticipant" ADD COLUMN IF NOT EXISTS "deckSourceVersion" INTEGER;

-- The old featured deck (User.featuredBey1..3) is moved to a saved deck by
-- the application, idempotently, the first time each player needs it
-- (lib/savedDecks.ensureLegacyFeatured) — data changes don't belong in an
-- automatic additive migration.
