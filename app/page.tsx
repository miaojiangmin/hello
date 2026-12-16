import Link from 'next/link';
import { APP_NAME } from '@/lib/constants';

const steps = [
  { title: '填写题目', desc: '标题 + 选项，单选多选都支持' },
  { title: '发布拿链接', desc: '自动生成分享链接、二维码和管理链接' },
  { title: '看结果', desc: '票数与占比自动统计，按票数排序' },
];

export default function HomePage() {
  return (
    <main className="flex flex-1 flex-col">
      <header className="flex items-center justify-between py-6">
        <span className="text-lg font-semibold tracking-tight">{APP_NAME}</span>
        <Link href="/privacy" className="text-sm text-ink-500 underline-offset-4 hover:underline">
          隐私与能力边界
        </Link>
      </header>

      <section className="mt-6">
        <p className="inline-flex items-center rounded-full bg-brand-50 px-3 py-1 text-sm text-brand-700">
          免登录 · 不下载
        </p>
        <h1 className="mt-4 text-3xl font-bold leading-tight tracking-tight sm:text-4xl">
          30 秒发起一个投票
        </h1>
        <p className="mt-3 text-base leading-relaxed text-ink-700">
          一条链接发到群里，手机点开就能投。票数、占比自动统计，截止时间到点自动停止收集。
        </p>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <Link href="/create" className="btn-primary w-full sm:w-auto">
            创建投票
          </Link>
          <Link href="/privacy" className="btn-secondary w-full sm:w-auto">
            了解匿名与防刷边界
          </Link>
        </div>
      </section>

      <section className="mt-10 grid gap-3">
        {steps.map((step, index) => (
          <div key={step.title} className="card flex items-start gap-3 p-4">
            <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-100 text-sm font-semibold text-brand-700">
              {index + 1}
            </span>
            <div>
              <p className="font-medium">{step.title}</p>
              <p className="mt-1 text-sm text-ink-500">{step.desc}</p>
            </div>
          </div>
        ))}
      </section>

      <section className="mt-10">
        <h2 className="text-base font-semibold">适合这些场景</h2>
        <ul className="mt-3 grid gap-2 text-sm text-ink-700">
          <li className="card p-3">团队快速决策：去哪儿吃饭、选方案</li>
          <li className="card p-3">活动时间协调：多个候选日期多选</li>
          <li className="card p-3">轻量问卷：满意度、意向收集</li>
        </ul>
      </section>

      <footer className="mt-auto pt-10 text-xs leading-relaxed text-ink-500">
        <p>
          本工具默认匿名，不收集参与者姓名与联系方式；为防刷会短期保存不可逆的哈希标识，30 天内清除。
          同一设备默认限投一次，但不承诺「一人一票」。
        </p>
        <p className="mt-2">
          <Link href="/privacy" className="underline underline-offset-4">
            查看完整说明
          </Link>
        </p>
      </footer>
    </main>
  );
}
