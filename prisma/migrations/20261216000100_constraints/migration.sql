-- 架构文档 4.4：Prisma schema 无法表达的部分唯一索引与检查约束（手写 SQL）

-- 去重：仅当 dedupe_key 非空时生效（allow_multiple_submissions = true 时为 NULL）
CREATE UNIQUE INDEX submissions_poll_dedupe_key
  ON submissions (poll_id, dedupe_key)
  WHERE dedupe_key IS NOT NULL;

-- 兜底长度/格式约束（应用层 zod 已校验，DB 层防止绕过）
ALTER TABLE polls
  ADD CONSTRAINT polls_title_len      CHECK (char_length(title) BETWEEN 1 AND 100),
  ADD CONSTRAINT polls_desc_len       CHECK (description IS NULL OR char_length(description) <= 500),
  ADD CONSTRAINT polls_slug_len       CHECK (slug ~ '^[0-9A-Za-z]{10}$'),
  ADD CONSTRAINT polls_count_nonneg   CHECK (submission_count >= 0);

ALTER TABLE questions
  ADD CONSTRAINT questions_title_len  CHECK (char_length(title) BETWEEN 1 AND 200);

ALTER TABLE options
  ADD CONSTRAINT options_label_len    CHECK (char_length(label) BETWEEN 1 AND 80);

ALTER TABLE submissions
  ADD CONSTRAINT submissions_keys_len CHECK (char_length(idempotency_key) BETWEEN 8 AND 64);
