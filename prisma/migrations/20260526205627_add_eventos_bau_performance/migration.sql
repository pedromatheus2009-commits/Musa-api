-- CreateTable
CREATE TABLE "eventos" (
    "id" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "titulo" VARCHAR(200) NOT NULL,
    "descricao" TEXT,
    "data_hora" TIMESTAMP(3) NOT NULL,
    "duracao_min" INTEGER,
    "local" TEXT,
    "online" BOOLEAN NOT NULL DEFAULT false,
    "link_online" TEXT,
    "preco" INTEGER NOT NULL,
    "vagas" INTEGER NOT NULL,
    "imagem_url" TEXT,
    "status" TEXT NOT NULL DEFAULT 'rascunho',
    "created_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "eventos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inscricoes" (
    "id" TEXT NOT NULL,
    "evento_id" TEXT NOT NULL,
    "nome" VARCHAR(150) NOT NULL,
    "email" VARCHAR(200) NOT NULL,
    "whatsapp" VARCHAR(20) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'aguardando_pagamento',
    "origem" TEXT NOT NULL DEFAULT 'online',
    "valor_pago" INTEGER,
    "stripe_session_id" TEXT,
    "hold_expires_at" TIMESTAMP(3),
    "lembrete_enviado_em" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inscricoes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bau_itens" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "titulo" VARCHAR(150) NOT NULL,
    "descricao" TEXT,
    "preco" INTEGER,
    "tipo" TEXT NOT NULL,
    "categoria" TEXT,
    "fotos" TEXT[],
    "whatsapp" VARCHAR(20) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pendente',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bau_itens_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "eventos_status_data_hora_idx" ON "eventos"("status", "data_hora");

-- CreateIndex
CREATE INDEX "eventos_created_by_id_idx" ON "eventos"("created_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "inscricoes_stripe_session_id_key" ON "inscricoes"("stripe_session_id");

-- CreateIndex
CREATE INDEX "inscricoes_evento_id_status_idx" ON "inscricoes"("evento_id", "status");

-- CreateIndex
CREATE INDEX "inscricoes_status_hold_expires_at_idx" ON "inscricoes"("status", "hold_expires_at");

-- CreateIndex
CREATE INDEX "bau_itens_status_created_at_idx" ON "bau_itens"("status", "created_at");

-- CreateIndex
CREATE INDEX "bau_itens_user_id_idx" ON "bau_itens"("user_id");

-- CreateIndex
CREATE INDEX "feed_posts_user_id_idx" ON "feed_posts"("user_id");

-- CreateIndex
CREATE INDEX "feed_posts_publicado_created_at_idx" ON "feed_posts"("publicado", "created_at");

-- CreateIndex
CREATE INDEX "partnerships_lida_created_at_idx" ON "partnerships"("lida", "created_at");

-- CreateIndex
CREATE INDEX "password_reset_tokens_user_id_idx" ON "password_reset_tokens"("user_id");

-- CreateIndex
CREATE INDEX "posts_profile_id_idx" ON "posts"("profile_id");

-- CreateIndex
CREATE INDEX "profile_categories_category_id_idx" ON "profile_categories"("category_id");

-- CreateIndex
CREATE INDEX "profiles_ativo_aprovado_created_at_idx" ON "profiles"("ativo", "aprovado", "created_at");

-- CreateIndex
CREATE INDEX "reviews_profile_id_idx" ON "reviews"("profile_id");

-- CreateIndex
CREATE INDEX "services_profile_id_idx" ON "services"("profile_id");

-- AddForeignKey
ALTER TABLE "eventos" ADD CONSTRAINT "eventos_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inscricoes" ADD CONSTRAINT "inscricoes_evento_id_fkey" FOREIGN KEY ("evento_id") REFERENCES "eventos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bau_itens" ADD CONSTRAINT "bau_itens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
