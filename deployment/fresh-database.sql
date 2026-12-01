-- Fresh Musa database. Refuses an existing schema; no historical data or demo users.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
CREATE SCHEMA musa;
REVOKE ALL ON SCHEMA musa FROM PUBLIC;
SET LOCAL search_path = musa, pg_catalog;
CREATE TABLE "_prisma_migrations" (
  id varchar(36) PRIMARY KEY, checksum varchar(64) NOT NULL,
  finished_at timestamptz, migration_name varchar(255) NOT NULL,
  logs text, rolled_back_at timestamptz,
  started_at timestamptz NOT NULL DEFAULT now(), applied_steps_count integer NOT NULL DEFAULT 0
);

-- 20260417003102_init
-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "password" TEXT NOT NULL,
    "nome" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "profiles" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "nome" VARCHAR(100) NOT NULL,
    "role" TEXT NOT NULL,
    "bio" TEXT,
    "cidade" TEXT,
    "whatsapp" VARCHAR(20),
    "preco" VARCHAR(50),
    "foto_url" TEXT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "services" (
    "id" TEXT NOT NULL,
    "profile_id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,

    CONSTRAINT "services_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "categories" (
    "id" SERIAL NOT NULL,
    "nome" TEXT NOT NULL,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "profile_categories" (
    "profile_id" TEXT NOT NULL,
    "category_id" INTEGER NOT NULL,

    CONSTRAINT "profile_categories_pkey" PRIMARY KEY ("profile_id","category_id")
);

-- CreateTable
CREATE TABLE "reviews" (
    "id" TEXT NOT NULL,
    "profile_id" TEXT NOT NULL,
    "autor_nome" TEXT NOT NULL,
    "nota" INTEGER NOT NULL,
    "comentario" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reviews_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "profiles_user_id_key" ON "profiles"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "categories_nome_key" ON "categories"("nome");

-- AddForeignKey
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "services" ADD CONSTRAINT "services_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "profile_categories" ADD CONSTRAINT "profile_categories_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "profile_categories" ADD CONSTRAINT "profile_categories_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "_prisma_migrations" (id,checksum,migration_name,finished_at,applied_steps_count) VALUES (pg_catalog.gen_random_uuid()::text,'7e9c74376ef1d8c3965820ffbadaa7d374bc0e3eb1f5a27099dc157bcfdf2d82','20260417003102_init',now(),1);

-- 20260417144300_add_posts
-- CreateTable
CREATE TABLE "posts" (
    "id" TEXT NOT NULL,
    "profile_id" TEXT NOT NULL,
    "titulo" VARCHAR(200),
    "conteudo" TEXT,
    "imagem_url" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "posts_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "posts" ADD CONSTRAINT "posts_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "_prisma_migrations" (id,checksum,migration_name,finished_at,applied_steps_count) VALUES (pg_catalog.gen_random_uuid()::text,'aa0cca9d2689de8d3655899957a6b419723b3a7231a70d97a55a32d27167fb41','20260417144300_add_posts',now(),1);

-- 20260417150607_add_feed_admin
-- AlterTable
ALTER TABLE "users" ADD COLUMN     "is_admin" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "feed_posts" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "titulo" VARCHAR(200) NOT NULL,
    "conteudo" TEXT,
    "imagem_url" TEXT,
    "publicado" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "feed_posts_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "feed_posts" ADD CONSTRAINT "feed_posts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "_prisma_migrations" (id,checksum,migration_name,finished_at,applied_steps_count) VALUES (pg_catalog.gen_random_uuid()::text,'50722c3ef7814152ed68d1f2a5c234f2bab58bc3e3de563eeb0cc91956e90ca6','20260417150607_add_feed_admin',now(),1);

-- 20260417151206_add_password_reset
-- CreateTable
CREATE TABLE "password_reset_tokens" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "password_reset_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "password_reset_tokens_token_key" ON "password_reset_tokens"("token");

-- AddForeignKey
ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "_prisma_migrations" (id,checksum,migration_name,finished_at,applied_steps_count) VALUES (pg_catalog.gen_random_uuid()::text,'5cdb5a08adbae1e2f4bc9f550f9547eb4b1f2ff879d2accea3f4f92abf8264af','20260417151206_add_password_reset',now(),1);

-- 20260417210000_add_subscription_fields
ALTER TABLE "users" ADD COLUMN "stripe_customer_id" TEXT;
ALTER TABLE "users" ADD COLUMN "subscription_id" TEXT;
ALTER TABLE "users" ADD COLUMN "subscription_status" TEXT;
ALTER TABLE "users" ADD COLUMN "subscription_period_end" TIMESTAMP(3);

CREATE UNIQUE INDEX "users_stripe_customer_id_key" ON "users"("stripe_customer_id");
CREATE UNIQUE INDEX "users_subscription_id_key" ON "users"("subscription_id");

INSERT INTO "_prisma_migrations" (id,checksum,migration_name,finished_at,applied_steps_count) VALUES (pg_catalog.gen_random_uuid()::text,'7ad0179f8600492844d299c52ee163ba2e8b86b36848e7dacabfd10edffb5739','20260417210000_add_subscription_fields',now(),1);

-- 20260418120000_add_aprovado
ALTER TABLE "profiles" ADD COLUMN "aprovado" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "profiles" ALTER COLUMN "aprovado" SET DEFAULT false;

INSERT INTO "_prisma_migrations" (id,checksum,migration_name,finished_at,applied_steps_count) VALUES (pg_catalog.gen_random_uuid()::text,'af3365d062c0c14b7831eae260fdd137dcad88d6c5b5c284fe867ac6a2943bb0','20260418120000_add_aprovado',now(),1);

-- 20260418140000_add_video_and_categories
-- Add videoUrl to posts table
ALTER TABLE "posts" ADD COLUMN "video_url" TEXT;

-- Add videoUrl to feed_posts table
ALTER TABLE "feed_posts" ADD COLUMN "video_url" TEXT;

-- Add new categories (ignore if already exist)
INSERT INTO "categories" ("nome") VALUES
  ('Arte & Criação'),
  ('Casa & Cuidado'),
  ('Transporte'),
  ('Administrativo & Negócios'),
  ('Construção & Técnicos'),
  ('Jurídico'),
  ('Bem-estar & Esporte'),
  ('Eventos & Hospitalidade'),
  ('Saúde'),
  ('Beleza & Estética'),
  ('Moda & Imagem'),
  ('Educação'),
  ('Tecnologia & Digital')
ON CONFLICT (nome) DO NOTHING;

INSERT INTO "_prisma_migrations" (id,checksum,migration_name,finished_at,applied_steps_count) VALUES (pg_catalog.gen_random_uuid()::text,'dcf3fbcf26013ab378a8f10efb5867b6f2b523062792d8c69ee365fdb1e74287','20260418140000_add_video_and_categories',now(),1);

-- 20260418160000_add_partnerships
CREATE TABLE "partnerships" (
  "id" TEXT NOT NULL,
  "nome" VARCHAR(200) NOT NULL,
  "empresa" VARCHAR(200) NOT NULL,
  "email" VARCHAR(200) NOT NULL,
  "tipo" VARCHAR(100) NOT NULL,
  "mensagem" TEXT NOT NULL,
  "lida" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "partnerships_pkey" PRIMARY KEY ("id")
);

INSERT INTO "_prisma_migrations" (id,checksum,migration_name,finished_at,applied_steps_count) VALUES (pg_catalog.gen_random_uuid()::text,'dec3bba0b4f1ebaa60e55d8c7faec4ccc1b323aeddec9741713e5aaf6410798d','20260418160000_add_partnerships',now(),1);

-- 20260419100000_add_post_destaque_review_medias
-- AlterTable: adiciona campo destaque no portfólio
ALTER TABLE "posts" ADD COLUMN "destaque" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable: mídias de avaliações (fotos e vídeos)
CREATE TABLE "review_medias" (
    "id" TEXT NOT NULL,
    "review_id" TEXT NOT NULL,
    "tipo" VARCHAR(10) NOT NULL,
    "url" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "review_medias_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "review_medias" ADD CONSTRAINT "review_medias_review_id_fkey"
    FOREIGN KEY ("review_id") REFERENCES "reviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "_prisma_migrations" (id,checksum,migration_name,finished_at,applied_steps_count) VALUES (pg_catalog.gen_random_uuid()::text,'d12dd36086b20a8ce7e4046dafd47a359d08868359ee05fc48c2449fe97ccfbd','20260419100000_add_post_destaque_review_medias',now(),1);

-- 20260419110000_add_post_tipo
-- Distingue posts de portfólio dos posts do feed pessoal do profissional
ALTER TABLE "posts" ADD COLUMN "tipo" VARCHAR(20) NOT NULL DEFAULT 'portfolio';

INSERT INTO "_prisma_migrations" (id,checksum,migration_name,finished_at,applied_steps_count) VALUES (pg_catalog.gen_random_uuid()::text,'2af1606ebebf5960d674a00668b4bf2d4324e842c5349c4f2925e69c110ad288','20260419110000_add_post_tipo',now(),1);

-- 20260420100000_add_profile_slug
-- AlterTable: adiciona slug único ao perfil
ALTER TABLE "profiles" ADD COLUMN "slug" VARCHAR(100);
CREATE UNIQUE INDEX "profiles_slug_key" ON "profiles"("slug");

INSERT INTO "_prisma_migrations" (id,checksum,migration_name,finished_at,applied_steps_count) VALUES (pg_catalog.gen_random_uuid()::text,'49b8ba5e604fde6c4ffd44b460d91d8df80a876af152dca431ce00fb85b0d3b1','20260420100000_add_profile_slug',now(),1);

-- 20260420110000_add_feed_social
-- AlterTable: link feed_posts ao perfil do profissional
ALTER TABLE "feed_posts" ADD COLUMN "profile_id" TEXT;
ALTER TABLE "feed_posts" ADD CONSTRAINT "feed_posts_profile_id_fkey"
  FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateTable: curtidas no feed
CREATE TABLE "feed_likes" (
    "id" TEXT NOT NULL,
    "feed_post_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feed_likes_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "feed_likes_feed_post_id_user_id_key" ON "feed_likes"("feed_post_id", "user_id");
ALTER TABLE "feed_likes" ADD CONSTRAINT "feed_likes_feed_post_id_fkey"
  FOREIGN KEY ("feed_post_id") REFERENCES "feed_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "feed_likes" ADD CONSTRAINT "feed_likes_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable: comentários do feed (com suporte a threads via parent_id)
CREATE TABLE "feed_comments" (
    "id" TEXT NOT NULL,
    "feed_post_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "autor_nome" TEXT NOT NULL,
    "texto" TEXT NOT NULL,
    "parent_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feed_comments_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "feed_comments" ADD CONSTRAINT "feed_comments_feed_post_id_fkey"
  FOREIGN KEY ("feed_post_id") REFERENCES "feed_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "feed_comments" ADD CONSTRAINT "feed_comments_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "feed_comments" ADD CONSTRAINT "feed_comments_parent_id_fkey"
  FOREIGN KEY ("parent_id") REFERENCES "feed_comments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "_prisma_migrations" (id,checksum,migration_name,finished_at,applied_steps_count) VALUES (pg_catalog.gen_random_uuid()::text,'27e0c1e7cddae25f49853e6a8c1ef68cb86b02f044137a18f38b3555dddf0c35','20260420110000_add_feed_social',now(),1);

-- 20260526205627_add_eventos_bau_performance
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

INSERT INTO "_prisma_migrations" (id,checksum,migration_name,finished_at,applied_steps_count) VALUES (pg_catalog.gen_random_uuid()::text,'ca359a48af042ca09286cc1a41edd4f32c80e01e6c45f8a5ee93c2f197317260','20260526205627_add_eventos_bau_performance',now(),1);

-- 202611290001_platform
-- AlterTable
ALTER TABLE "inscricoes" ADD COLUMN     "valor_esperado" INTEGER;

-- CreateTable
CREATE TABLE "assistant_settings" (
    "id" TEXT NOT NULL DEFAULT 'musa',
    "draft" JSONB NOT NULL,
    "active" JSONB,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "version" INTEGER NOT NULL DEFAULT 0,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "assistant_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assistant_versions" (
    "id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "config" JSONB NOT NULL,
    "authorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assistant_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conversations" (
    "id" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'human',
    "revision" INTEGER NOT NULL DEFAULT 0,
    "unread" INTEGER NOT NULL DEFAULT 0,
    "lastInboundAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conversation_messages" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "externalId" TEXT,
    "replyToId" TEXT,
    "direction" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'text',
    "text" TEXT NOT NULL,
    "mediaId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'received',
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "conversation_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_notifications" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "target" TEXT,
    "readAt" TIMESTAMP(3),
    "pushedAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "push_devices" (
    "endpoint" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "push_devices_pkey" PRIMARY KEY ("endpoint")
);

-- CreateTable
CREATE TABLE "finance_entries" (
    "id" TEXT NOT NULL,
    "sourceId" TEXT,
    "type" TEXT NOT NULL,
    "center" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "counterparty" TEXT,
    "eventId" TEXT,
    "amount" INTEGER NOT NULL,
    "fee" INTEGER NOT NULL DEFAULT 0,
    "settledAmount" INTEGER NOT NULL DEFAULT 0,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "settledAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'open',
    "note" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "finance_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "operation_items" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "dueAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'draft',
    "sourceUrl" TEXT,
    "assignee" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "operation_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "space_reservations" (
    "id" TEXT NOT NULL,
    "space" TEXT NOT NULL,
    "customer" TEXT NOT NULL,
    "contact" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "note" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "space_reservations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_items" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "minimum" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "unitCost" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stock_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_movements" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL,
    "reason" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_audit" (
    "id" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_audit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "assistant_versions_version_key" ON "assistant_versions"("version");

-- CreateIndex
CREATE UNIQUE INDEX "conversations_phone_key" ON "conversations"("phone");

-- CreateIndex
CREATE INDEX "conversations_updatedAt_idx" ON "conversations"("updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "conversation_messages_externalId_key" ON "conversation_messages"("externalId");

-- CreateIndex
CREATE UNIQUE INDEX "conversation_messages_replyToId_key" ON "conversation_messages"("replyToId");

-- CreateIndex
CREATE INDEX "conversation_messages_status_createdAt_idx" ON "conversation_messages"("status", "createdAt");

-- CreateIndex
CREATE INDEX "conversation_messages_conversationId_createdAt_idx" ON "conversation_messages"("conversationId", "createdAt");

-- CreateIndex
CREATE INDEX "platform_notifications_createdAt_idx" ON "platform_notifications"("createdAt");

-- CreateIndex
CREATE INDEX "push_devices_userId_idx" ON "push_devices"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "finance_entries_sourceId_key" ON "finance_entries"("sourceId");

-- CreateIndex
CREATE INDEX "finance_entries_type_dueAt_idx" ON "finance_entries"("type", "dueAt");

-- CreateIndex
CREATE INDEX "operation_items_kind_dueAt_idx" ON "operation_items"("kind", "dueAt");

-- CreateIndex
CREATE INDEX "space_reservations_space_startsAt_endsAt_idx" ON "space_reservations"("space", "startsAt", "endsAt");

-- CreateIndex
CREATE UNIQUE INDEX "stock_items_name_key" ON "stock_items"("name");

-- CreateIndex
CREATE INDEX "stock_movements_itemId_createdAt_idx" ON "stock_movements"("itemId", "createdAt");

-- CreateIndex
CREATE INDEX "platform_audit_createdAt_idx" ON "platform_audit"("createdAt");

-- AddForeignKey
ALTER TABLE "conversation_messages" ADD CONSTRAINT "conversation_messages_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "stock_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "_prisma_migrations" (id,checksum,migration_name,finished_at,applied_steps_count) VALUES (pg_catalog.gen_random_uuid()::text,'e2dda3a086b2b255bcce9d48d36cf0e6e89a1d5180f3ffa9694cc5e708b906b5','202611290001_platform',now(),1);

-- 202611290002_social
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

INSERT INTO "_prisma_migrations" (id,checksum,migration_name,finished_at,applied_steps_count) VALUES (pg_catalog.gen_random_uuid()::text,'6f5d963f41d412fc8c538920d6c02a33e20cc7ea5d0b9c9c4748d21c3ba8a8d4','202611290002_social',now(),1);

-- 20261129171140_serverless_runtime
-- CreateTable
CREATE TABLE "job_leases" (
    "name" TEXT NOT NULL,
    "owner" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "job_leases_pkey" PRIMARY KEY ("name")
);

-- CreateTable
CREATE TABLE "rate_limit_buckets" (
    "key" TEXT NOT NULL,
    "hits" INTEGER NOT NULL,
    "reset_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rate_limit_buckets_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "reminder_dispatches" (
    "inscription_id" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "reminder_dispatches_pkey" PRIMARY KEY ("inscription_id")
);

-- CreateIndex
CREATE INDEX "rate_limit_buckets_reset_at_idx" ON "rate_limit_buckets"("reset_at");

INSERT INTO "_prisma_migrations" (id,checksum,migration_name,finished_at,applied_steps_count) VALUES (pg_catalog.gen_random_uuid()::text,'2607100c0865234d7f4bed5baa00dde5f7fa1d4e40fbc5a7c931f616702b734a','20261129171140_serverless_runtime',now(),1);

-- 20261129171621_durable_payment_notifications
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

INSERT INTO "_prisma_migrations" (id,checksum,migration_name,finished_at,applied_steps_count) VALUES (pg_catalog.gen_random_uuid()::text,'e7e5812bb4adecf7556f48c72be0f53f46d48b721b1c539fd7eeb361033c6181','20261129171621_durable_payment_notifications',now(),1);
ALTER TABLE musa."_prisma_migrations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE musa."users" ENABLE ROW LEVEL SECURITY;
ALTER TABLE musa."profiles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE musa."services" ENABLE ROW LEVEL SECURITY;
ALTER TABLE musa."categories" ENABLE ROW LEVEL SECURITY;
ALTER TABLE musa."profile_categories" ENABLE ROW LEVEL SECURITY;
ALTER TABLE musa."reviews" ENABLE ROW LEVEL SECURITY;
ALTER TABLE musa."posts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE musa."feed_posts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE musa."password_reset_tokens" ENABLE ROW LEVEL SECURITY;
ALTER TABLE musa."partnerships" ENABLE ROW LEVEL SECURITY;
ALTER TABLE musa."review_medias" ENABLE ROW LEVEL SECURITY;
ALTER TABLE musa."feed_likes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE musa."feed_comments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE musa."eventos" ENABLE ROW LEVEL SECURITY;
ALTER TABLE musa."inscricoes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE musa."bau_itens" ENABLE ROW LEVEL SECURITY;
ALTER TABLE musa."assistant_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE musa."assistant_versions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE musa."conversations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE musa."conversation_messages" ENABLE ROW LEVEL SECURITY;
ALTER TABLE musa."platform_notifications" ENABLE ROW LEVEL SECURITY;
ALTER TABLE musa."push_devices" ENABLE ROW LEVEL SECURITY;
ALTER TABLE musa."finance_entries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE musa."operation_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE musa."space_reservations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE musa."stock_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE musa."stock_movements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE musa."platform_audit" ENABLE ROW LEVEL SECURITY;
ALTER TABLE musa."social_posts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE musa."job_leases" ENABLE ROW LEVEL SECURITY;
ALTER TABLE musa."rate_limit_buckets" ENABLE ROW LEVEL SECURITY;
ALTER TABLE musa."reminder_dispatches" ENABLE ROW LEVEL SECURITY;
ALTER TABLE musa."template_dispatches" ENABLE ROW LEVEL SECURITY;

-- All application access will go through the authorized backend role, configured separately.
DO $musa_security$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON SCHEMA musa FROM %I',r);
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA musa FROM %I',r);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA musa FROM %I',r);
    END IF;
  END LOOP;
END $musa_security$;
REVOKE ALL ON ALL TABLES IN SCHEMA musa FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA musa FROM PUBLIC;
COMMIT;
SELECT (SELECT count(*) FROM pg_catalog.pg_tables WHERE schemaname='musa') AS tables,
       (SELECT count(*) FROM musa._prisma_migrations WHERE finished_at IS NOT NULL) AS migrations,
       (SELECT count(*) FROM musa.users) AS users,
       (SELECT count(*) FROM musa.categories) AS categories;
