import { siteConfig } from '../config/site';

interface WhatsAppFloatingButtonProps {
  hidden?: boolean;
}

export function WhatsAppFloatingButton({ hidden = false }: WhatsAppFloatingButtonProps) {
  if (hidden) return null;

  return (
    <a
      href={siteConfig.whatsappHref}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Chat with Imarisha Lodge on WhatsApp (${siteConfig.whatsappDisplayNumber})`}
      title={`Chat on WhatsApp · ${siteConfig.whatsappDisplayNumber}`}
      className="fixed right-4 bottom-4 z-40 inline-flex h-14 w-14 cursor-pointer items-center justify-center rounded-full bg-[#1FA855] text-white shadow-[0_14px_30px_-8px_rgba(9,19,33,0.45)] ring-1 ring-white/25 transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-0.5 hover:bg-[#178E46] hover:shadow-[0_18px_36px_-8px_rgba(23,142,70,0.5)] active:translate-y-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#168C83] sm:right-6 sm:bottom-6"
    >
      <svg
        viewBox="0 0 32 32"
        className="h-7 w-7 fill-current"
        aria-hidden="true"
        focusable="false"
      >
        <path d="M16.004 3.2C8.948 3.2 3.2 8.946 3.2 16c0 2.256.59 4.46 1.712 6.404L3.094 29l6.754-1.772A12.748 12.748 0 0 0 16.004 28.8C23.058 28.8 28.8 23.054 28.8 16S23.058 3.2 16.004 3.2Zm0 23.432a10.6 10.6 0 0 1-5.408-1.482l-.388-.23-4.008 1.052 1.07-3.908-.252-.402A10.584 10.584 0 0 1 5.368 16c0-5.864 4.77-10.632 10.636-10.632 5.862 0 10.628 4.768 10.628 10.632 0 5.864-4.766 10.632-10.628 10.632Zm5.834-7.962c-.32-.16-1.894-.934-2.186-1.042-.294-.106-.508-.16-.72.16-.214.32-.826 1.042-1.012 1.254-.186.214-.374.24-.694.08-.32-.16-1.35-.498-2.572-1.588-.95-.848-1.592-1.896-1.778-2.216-.186-.32-.02-.494.14-.652.144-.144.32-.374.48-.56.16-.186.214-.32.32-.534.106-.214.054-.4-.026-.56-.08-.16-.72-1.734-.986-2.374-.26-.624-.524-.54-.72-.55-.186-.008-.4-.01-.614-.01-.214 0-.56.08-.854.4-.294.32-1.12 1.094-1.12 2.668s1.146 3.094 1.306 3.308c.16.214 2.256 3.446 5.466 4.832.764.33 1.36.526 1.824.674.766.244 1.464.21 2.016.128.614-.092 1.894-.774 2.16-1.522.268-.748.268-1.388.188-1.522-.08-.132-.294-.212-.614-.372Z" />
      </svg>
    </a>
  );
}
