import { FeedbackForm } from "@/components/widgets/feedback-form";
import { PageHeader, PageContainer } from "@merqo/ui";

export const revalidate = 0;

export default function DashboardFeedbackPage() {
  return (
    <PageContainer width="full" className="space-y-6">
      <PageHeader eyebrow="Help shape QKit" title="Feedback" className="mb-6">
        What&apos;s working, what&apos;s missing, what&apos;s broken? We read
        every note.
      </PageHeader>
      <FeedbackForm
        source="vendor"
        metric="nps"
        prompt="How likely are you to recommend QKit to another vendor?"
      />
    </PageContainer>
  );
}
