import type { Metadata } from 'next';
import JourneyReference from '@/components/pathlab-landing/journey-reference';
import landing from '@/components/pathlab-landing/landing.module.css';
import s from '@/components/pathlab-landing/journey-canvas.module.css';

export const metadata: Metadata = { title: '半年研究计划｜PathLab' };

export default function ResearchPlanPage() {
  return (
    <div className={`${landing.landing} paper-desk`}>
      <main className={s.referencePage}>
        <a href="/#takeaway" className={s.referenceBack}>返回首页演示</a>
        <JourneyReference standalone />
      </main>
    </div>
  );
}
