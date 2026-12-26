export default function ChatbotAvatar({ size = 'sm', thinking = false, showStatus = false }) {
  const dims =
    size === 'lg'
      ? 'w-16 h-16 rounded-2xl'
      : size === 'md'
        ? 'w-9 h-9 rounded-full'
        : 'w-8 h-8 rounded-full';

  return (
    <div className={`relative inline-flex items-center justify-center shrink-0 ${dims}`}>
      <div
        className={`w-full h-full ${
          size === 'lg' ? 'rounded-2xl' : 'rounded-full'
        } bg-gradient-to-br from-indigo-600 via-brand-600 to-violet-600 shadow-md ring-2 ring-white flex items-center justify-center overflow-hidden ${
          thinking ? 'animate-pulse' : ''
        }`}
      >
        <svg
          viewBox="0 0 64 64"
          className="w-full h-full"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-label="EduMind AI Avatar"
        >
          {/* Graduation cap top */}
          <path d="M32 10L52 19L32 28L12 19L32 10Z" fill="#E0E7FF" />
          <path d="M48 21V29" stroke="#C7D2FE" strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="48" cy="30.5" r="2" fill="#FDE68A" />

          {/* Friendly AI head */}
          <rect x="17" y="25" width="30" height="24" rx="10" fill="#FFFFFF" />
          {/* Visor / face screen */}
          <rect x="21" y="30" width="22" height="12" rx="6" fill="#1E1B4B" />
          {/* Glowing eyes */}
          <circle cx="27.5" cy="36" r="2.3" fill="#38BDF8" />
          <circle cx="36.5" cy="36" r="2.3" fill="#38BDF8" />
          {/* Friendly smile */}
          <path
            d="M28.5 40C29.6 41.2 34.4 41.2 35.5 40"
            stroke="#A5B4FC"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          {/* Ear nodes */}
          <rect x="13.5" y="33" width="3.5" height="8" rx="1.75" fill="#C7D2FE" />
          <rect x="47" y="33" width="3.5" height="8" rx="1.75" fill="#C7D2FE" />
        </svg>
      </div>

      {showStatus && (
        <span
          className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white"
          title="Online"
        />
      )}
    </div>
  );
}
