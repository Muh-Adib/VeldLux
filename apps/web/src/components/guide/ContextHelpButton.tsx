import React from 'react';
import { HelpCircle } from 'lucide-react';

interface ContextHelpButtonProps {
  topicId: string;
  title?: string;
  onClick: (topicId: string) => void;
  className?: string;
}

export const ContextHelpButton: React.FC<ContextHelpButtonProps> = ({
  topicId,
  title = 'Buka bantuan terkait',
  onClick,
  className = '',
}) => {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick(topicId);
      }}
      aria-label={title}
      title={title}
      className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-white/10 bg-[#1F222A] text-[#A6ABB8] transition hover:border-[#FF7849]/50 hover:bg-[#FF7849]/15 hover:text-[#FF7849] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF7849] ${className}`}
    >
      <HelpCircle className="h-3 w-3" />
    </button>
  );
};
