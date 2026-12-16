import type { Metadata } from 'next';
import { CreateForm } from '@/components/create/create-form';

export const metadata: Metadata = {
  title: '创建投票',
  description: '免登录创建投票或问卷，发布后获得分享链接、二维码与管理链接。',
};

export default function CreatePage() {
  return (
    <main className="flex flex-1 flex-col">
      <CreateForm />
    </main>
  );
}
