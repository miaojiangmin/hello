import type { ResultVisibility } from '@/lib/constants';

/** 创建页表单值（与共享 zod schema 的字段一一对应） */
export interface CreateFormValues {
  title: string;
  description: string;
  isAnonymous: boolean;
  allowMultipleSubmissions: boolean;
  resultsVisibility: ResultVisibility;
  closesAt: string;
  questions: QuestionFormValue[];
}

export interface QuestionFormValue {
  title: string;
  type: 'single' | 'multiple';
  required: boolean;
  options: { label: string }[];
}

export const emptyQuestion = (): QuestionFormValue => ({
  title: '',
  type: 'single',
  required: true,
  options: [{ label: '' }, { label: '' }],
});

export const defaultCreateValues = (): CreateFormValues => ({
  title: '',
  description: '',
  isAnonymous: true,
  allowMultipleSubmissions: false,
  resultsVisibility: 'AFTER_SUBMIT',
  closesAt: '',
  questions: [emptyQuestion()],
});
