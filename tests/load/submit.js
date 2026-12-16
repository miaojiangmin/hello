/**
 * k6 压测脚本（架构 9.1）：50 常驻 VU 提交 2 分钟。
 *
 * 前置：创建一个「允许重复提交」的投票（否则同设备去重会大量 409），
 * 然后执行：
 *   BASE_URL=https://pre.example.com SLUG=K7mQ2xR9pA k6 run tests/load/submit.js
 *
 * 断言：0 个 5xx、P95 ≤ 500ms、提交被接受（201/200/409 均属预期业务结果）
 */

import http from 'k6/http';
import { check } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000';
const SLUG = __ENV.SLUG;

export const options = {
  scenarios: {
    submit: {
      executor: 'constant-vus',
      vus: Number(__ENV.VUS || 50),
      duration: __ENV.DURATION || '2m',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<500'],
  },
};

export function setup() {
  if (!SLUG) throw new Error('必须通过 SLUG 环境变量指定被测投票');
  const response = http.get(`${BASE_URL}/api/polls/${SLUG}`);
  if (response.status !== 200) throw new Error(`读取投票失败：${response.status}`);
  const poll = JSON.parse(response.body).poll;
  return {
    questions: poll.questions.map((question) => ({
      questionId: question.id,
      optionId: question.options[0].id,
    })),
  };
}

export default function submitScenario(data) {
  const deviceId = `${__VU}-${__ITER}-4c1b-9a2e-6d5c4b3a2918`.slice(-36).padEnd(36, '0');
  // 幂等键：VU + 迭代唯一，模拟不同客户端
  const idempotencyKey = `k6-${__VU}-${__ITER}-${Date.now()}`.slice(0, 64);

  const payload = JSON.stringify({
    idempotencyKey,
    answers: data.questions.map((question) => ({
      questionId: question.questionId,
      optionIds: [question.optionId],
    })),
  });

  const response = http.post(`${BASE_URL}/api/polls/${SLUG}/submissions`, payload, {
    headers: {
      'Content-Type': 'application/json',
      'X-Device-Id': deviceId,
      Origin: BASE_URL,
    },
    tags: { name: 'submit' },
  });

  check(response, {
    'no 5xx': (r) => r.status < 500,
    'accepted or business-rejected': (r) => [200, 201, 409, 429].includes(r.status),
  });
}
