-- CreateTable
CREATE TABLE "social_posts" (
    "id" TEXT NOT NULL,
    "sourceId" TEXT,
    "permalink" TEXT NOT NULL,
    "caption" TEXT NOT NULL,
    "account" TEXT,
    "postedAt" TIMESTAMP(3),
    "eventId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "social_posts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "social_posts_sourceId_key" ON "social_posts"("sourceId");

-- CreateIndex
CREATE UNIQUE INDEX "social_posts_permalink_key" ON "social_posts"("permalink");

-- CreateIndex
CREATE UNIQUE INDEX "social_posts_eventId_key" ON "social_posts"("eventId");
