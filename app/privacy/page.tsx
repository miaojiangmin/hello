import type { Metadata } from 'next';
import Link from 'next/link';
import { APP_NAME } from '@/lib/constants';

export const metadata: Metadata = {
  title: '隐私与能力边界',
  description: '匿名投票的隐私说明、防刷能力边界与数据保留策略。',
};

const sections = [
  {
    title: '我们收集什么',
    items: [
      '发起人填写的标题、说明、题目与选项，以及匿名开关、截止时间、结果可见性等设置。',
      '参与者的选择结果（哪道题选了哪个选项）。',
      '为防刷与排查滥用，短期保存不可逆的哈希标识（IP、浏览器 UA、设备标识），不保存原文。',
    ],
  },
  {
    title: '我们不收集什么',
    items: [
      '不要求注册、登录，不收集姓名、手机号、邮箱、地址。',
      '不展示任何参与者维度的信息（没有名单、没有提交明细、没有设备指纹）。',
      '不接入第三方广告或行为追踪脚本。',
    ],
  },
  {
    title: '防刷能力边界（请如实理解）',
    items: [
      '同一浏览器默认只能提交一次；开启“允许重复提交”后可多次提交。',
      '清理浏览器缓存、使用无痕模式或更换设备，可以绕过该限制。',
      '因此我们只承诺“同一设备默认限投一次”，不承诺“一人一票”，结果适合内部决策参考。',
    ],
  },
  {
    title: '数据保留与删除',
    items: [
      '删除投票后，分享链接立即失效，所有访问者不可见。',
      '删除后的投票数据在 30 天内物理清除。',
      '防刷用哈希标识 30 天后抹除；行为埋点（不含答案内容）保留 90 天。',
    ],
  },
  {
    title: '凭证与安全',
    items: [
      '管理链接中的凭证只保存在你本机浏览器与链接片段中，不会进入服务端访问日志。',
      '管理链接是唯一管理凭证，丢失后无法找回，请及时保存。',
      '所有用户输入按纯文本渲染，不解析 HTML，防止脚本注入。',
    ],
  },
];

export default function PrivacyPage() {
  return (
    <main className="flex flex-1 flex-col pb-6">
      <header className="flex items-center justify-between py-5">
        <Link href="/" className="text-sm text-ink-500">
          ← 返回
        </Link>
        <span className="text-sm font-medium">{APP_NAME}</span>
        <span className="w-12" aria-hidden />
      </header>

      <h1 className="text-2xl font-bold">隐私与能力边界</h1>
      <p className="mt-2 text-sm leading-relaxed text-ink-500">
        本工具定位是“轻量、免登录、尽力而为”的投票与问卷工具。为了让结果可信、也为了不误导使用者，
        我们把收集范围与能力边界如实写在下面。
      </p>

      <div className="mt-6 space-y-4">
        {sections.map((section) => (
          <section key={section.title} className="card p-4">
            <h2 className="text-base font-semibold">{section.title}</h2>
            <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-ink-700">
              {section.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <p className="mt-6 text-xs leading-relaxed text-ink-300">
        未成年人或敏感信息的收集，合规责任由发起人承担；发起人可随时删除投票以终止数据访问。
      </p>
    </main>
  );
}
