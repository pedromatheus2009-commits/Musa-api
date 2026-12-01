-- CreateTable
CREATE TABLE "template_dispatches" (
    "id" TEXT NOT NULL,
    "dedup_key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "inscription_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "template_dispatches_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "template_dispatches_dedup_key_key" ON "template_dispatches"("dedup_key");

-- CreateIndex
CREATE INDEX "template_dispatches_status_created_at_idx" ON "template_dispatches"("status", "created_at");
