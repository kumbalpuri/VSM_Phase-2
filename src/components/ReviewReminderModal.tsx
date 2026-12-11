import React, { useState } from 'react';
import {
  BellRing,
  Mail,
  Copy,
  Check,
  CalendarCheck,
  X,
  ExternalLink,
} from 'lucide-react';
import { ValueStreamMap } from '../types/vsm';
import {
  addMonthsToIsoDate,
  DEFAULT_REVIEW_INTERVAL_MONTHS,
  getNormalizedTracking,
  ReviewReminderItem,
} from '../utils/vsmMath';

interface ReviewReminderModalProps {
  isOpen: boolean;
  reminders: ReviewReminderItem[];
  onClose: () => void;
  onUpdateMap: (updated: ValueStreamMap) => void;
  onOpenTracker: () => void;
}

function formatDateReadable(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  if (!m) return iso || '—';
  return `${m[3]}-${m[2]}-${m[1]}`;
}

export const ReviewReminderModal: React.FC<ReviewReminderModalProps> = ({
  isOpen,
  reminders,
  onClose,
  onUpdateMap,
  onOpenTracker,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [emailDrafts, setEmailDrafts] = useState<Record<string, string>>({});

  if (!isOpen || reminders.length === 0) return null;

  const getEffectiveEmail = (item: ReviewReminderItem) =>
    item.map.id in emailDrafts ? emailDrafts[item.map.id] : item.processOwnerEmail;

  const buildEmailContent = (item: ReviewReminderItem) => {
    const dueText = item.isOverdue
      ? `overdue by ${Math.abs(item.daysUntilReview)} day(s) (due ${formatDateReadable(
          item.nextReviewDate
        )})`
      : item.daysUntilReview === 0
      ? `due today (${formatDateReadable(item.nextReviewDate)})`
      : `due in ${item.daysUntilReview} day(s) on ${formatDateReadable(item.nextReviewDate)}`;

    const subject = `VSM Review Reminder: ${item.map.title} (${formatDateReadable(
      item.nextReviewDate
    )})`;
    const body = [
      `Dear ${item.processOwner},`,
      '',
      `This is a reminder that the Value Stream Map "${item.map.title}" (${item.department}) is scheduled for periodic review and is ${dueText}.`,
      '',
      `Last Creation / Review Date: ${formatDateReadable(item.reviewDate)}`,
      `Scheduled Next Review Date: ${formatDateReadable(item.nextReviewDate)}`,
      '',
      `Please review the Current/Future VSM parameters, cycle times, inventory buffers, and Kaizen actions with your CFT team and confirm if any process changes are required.`,
      '',
      'Best regards,',
      'VSM Studio Governance Tracker',
    ].join('\n');

    return { subject, body };
  };

  const handleSaveEmailAddress = (item: ReviewReminderItem, email: string) => {
    setEmailDrafts((prev) => ({ ...prev, [item.map.id]: email }));
    const currentTracking = getNormalizedTracking(item.map);
    onUpdateMap({
      ...item.map,
      tracking: {
        ...currentTracking,
        processOwnerEmail: email.trim(),
      },
    });
  };

  const handleCopyDraft = (item: ReviewReminderItem) => {
    const email = getEffectiveEmail(item);
    const { subject, body } = buildEmailContent(item);
    const fullText = `To: ${email || item.processOwner}\nSubject: ${subject}\n\n${body}`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(fullText).catch(() => {});
    }
    setCopiedId(item.map.id);
    window.setTimeout(() => {
      setCopiedId((prev) => (prev === item.map.id ? null : prev));
    }, 2200);
  };

  const handleMarkReviewed = (item: ReviewReminderItem) => {
    const todayIso = new Date().toISOString().split('T')[0];
    const nextIso = addMonthsToIsoDate(todayIso, DEFAULT_REVIEW_INTERVAL_MONTHS);
    const currentTracking = getNormalizedTracking(item.map);
    onUpdateMap({
      ...item.map,
      tracking: {
        ...currentTracking,
        reviewDate: todayIso,
        nextReviewDate: nextIso,
        comments: currentTracking.comments
          ? currentTracking.comments
          : `Reviewed on ${formatDateReadable(todayIso)}.`,
      },
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="vsm-review-reminder-title"
    >
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl max-w-2xl w-full max-h-[88vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-amber-50 border-b border-amber-200 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 mt-0.5">
              <BellRing className="w-5 h-5" />
            </div>
            <div>
              <h2
                id="vsm-review-reminder-title"
                className="text-sm font-bold text-slate-900"
              >
                VSM Review Reminder — Send Email to Process Owner
              </h2>
              <p className="text-xs text-amber-900/90 mt-0.5">
                {reminders.length === 1
                  ? '1 Value Stream Map is within 10 days of its scheduled review date (or overdue). Please send a review reminder email to the Process Owner.'
                  : `${reminders.length} Value Stream Maps are within 10 days of their scheduled review date (or overdue). Please send a review reminder email to each Process Owner.`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-amber-100 transition-colors"
            aria-label="Close review reminder popup"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Due Value Streams List */}
        <div className="p-5 overflow-auto space-y-3.5 bg-slate-50/70">
          {reminders.map((item) => {
            const email = getEffectiveEmail(item);
            const { subject, body } = buildEmailContent(item);
            const mailtoHref = `mailto:${encodeURIComponent(
              email.trim()
            )}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

            const statusLabel = item.isOverdue
              ? `Overdue by ${Math.abs(item.daysUntilReview)}d`
              : item.daysUntilReview === 0
              ? 'Due Today'
              : `Due in ${item.daysUntilReview}d`;

            return (
              <div
                key={item.map.id}
                className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 shadow-2xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-slate-900">
                      {item.map.title}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      Department: <span className="font-medium text-slate-700">{item.department}</span>{' '}
                      · Process Owner:{' '}
                      <span className="font-semibold text-slate-800">{item.processOwner}</span>
                    </div>
                  </div>
                  <div className="text-right">
                    <span
                      className={`inline-block text-[11px] font-bold px-2.5 py-1 rounded border font-mono tabular-nums ${
                        item.isOverdue
                          ? 'bg-red-50 border-red-300 text-red-800'
                          : 'bg-amber-50 border-amber-300 text-amber-900'
                      }`}
                    >
                      {statusLabel}
                    </span>
                    <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-1">
                      Review Date: {formatDateReadable(item.nextReviewDate)}
                    </div>
                  </div>
                </div>

                {/* Process Owner Email input */}
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <label
                    htmlFor={`owner-email-${item.map.id}`}
                    className="font-semibold text-slate-700 whitespace-nowrap"
                  >
                    Process Owner Email:
                  </label>
                  <input
                    id={`owner-email-${item.map.id}`}
                    type="email"
                    value={email}
                    onChange={(e) =>
                      setEmailDrafts((prev) => ({
                        ...prev,
                        [item.map.id]: e.target.value,
                      }))
                    }
                    onBlur={(e) => handleSaveEmailAddress(item, e.target.value)}
                    placeholder="Enter owner@company.com"
                    className="flex-1 min-w-[200px] px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                {/* Action buttons */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={mailtoHref}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      <span>Send Email to Process Owner</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => handleCopyDraft(item)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors"
                    >
                      {copiedId === item.map.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          <span className="text-emerald-700">Draft Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy Email Draft</span>
                        </>
                      )}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleMarkReviewed(item)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold transition-colors"
                    title="Sets Review Date to today and advances Next Review Date by 1.5 years"
                  >
                    <CalendarCheck className="w-3.5 h-3.5" />
                    <span>Mark Reviewed (+1.5 yrs)</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-white border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenTracker();
            }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:text-blue-800"
          >
            <span>Open Master VSM Tracker</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors"
          >
            Remind Me Later
          </button>
        </div>
      </div>
    </div>
  );
};
