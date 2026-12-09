export function IconeNav({ nome, tamanho = 'md' }: { nome: string; tamanho?: 'md' | 'lg' }) {
  const cls = tamanho === 'lg' ? 'h-5 w-5 shrink-0' : 'h-4 w-4 shrink-0';

  switch (nome) {
    case 'dashboard':
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className={cls}>
          <rect
            x="2.75"
            y="2.75"
            width="6"
            height="6"
            rx="1.75"
            stroke="currentColor"
            strokeWidth="1.65"
          />
          <rect
            x="11.25"
            y="2.75"
            width="6"
            height="4"
            rx="1.5"
            stroke="currentColor"
            strokeWidth="1.65"
          />
          <rect
            x="11.25"
            y="9.25"
            width="6"
            height="8"
            rx="1.75"
            stroke="currentColor"
            strokeWidth="1.65"
          />
          <rect
            x="2.75"
            y="11.25"
            width="6"
            height="6"
            rx="1.75"
            stroke="currentColor"
            strokeWidth="1.65"
          />
        </svg>
      );
    case 'atendimentos':
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className={cls}>
          <path
            d="M4 5.5A2.5 2.5 0 0 1 6.5 3h7A2.5 2.5 0 0 1 16 5.5v6A2.5 2.5 0 0 1 13.5 14H8l-3.5 2.75V14A2.5 2.5 0 0 1 4 11.5v-6Z"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinejoin="round"
          />
          <path
            d="M7.25 7.5h5.5M7.25 10.25h3.5"
            stroke="currentColor"
            strokeWidth="1.55"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'agenda':
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className={cls}>
          <rect
            x="3"
            y="4.25"
            width="14"
            height="12.75"
            rx="2.5"
            stroke="currentColor"
            strokeWidth="1.65"
          />
          <path
            d="M6.5 2.75v3M13.5 2.75v3M3 8.25h14"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
          />
          <circle cx="7.5" cy="12" r="1.1" fill="currentColor" />
          <circle cx="11.5" cy="12" r="1.1" fill="currentColor" />
        </svg>
      );
    case 'disponibilidade':
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className={cls}>
          <circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.65" />
          <path
            d="M10 6.25V10l2.75 1.75"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'servicos':
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className={cls}>
          <path
            d="M3.5 10.2V4.75A1.25 1.25 0 0 1 4.75 3.5h5.45l6.3 6.3a1.5 1.5 0 0 1 0 2.12l-4.58 4.58a1.5 1.5 0 0 1-2.12 0L3.5 10.2Z"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinejoin="round"
          />
          <circle cx="7.25" cy="7.25" r="1.1" fill="currentColor" />
        </svg>
      );
    case 'funcionarios':
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className={cls}>
          <circle cx="8" cy="6.75" r="2.75" stroke="currentColor" strokeWidth="1.65" />
          <path
            d="M3 16c.5-2.6 2.5-4.25 5-4.25s4.5 1.65 5 4.25"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
          />
          <path
            d="M13.5 5.5a2.25 2.25 0 0 1 0 4.5M15.25 12.25c1.25.55 2 1.75 2.25 3.5"
            stroke="currentColor"
            strokeWidth="1.55"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'profissionais':
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className={cls}>
          <rect
            x="3"
            y="4"
            width="14"
            height="12"
            rx="2.25"
            stroke="currentColor"
            strokeWidth="1.65"
          />
          <circle cx="7.75" cy="9" r="1.75" stroke="currentColor" strokeWidth="1.55" />
          <path
            d="M5.25 13.5c.45-1.15 1.4-1.75 2.5-1.75s2.05.6 2.5 1.75M12 8.25h2.75M12 11.25h2.25"
            stroke="currentColor"
            strokeWidth="1.55"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'mais':
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className={cls}>
          <rect
            x="3"
            y="3"
            width="5.75"
            height="5.75"
            rx="1.75"
            stroke="currentColor"
            strokeWidth="1.65"
          />
          <rect
            x="11.25"
            y="3"
            width="5.75"
            height="5.75"
            rx="1.75"
            stroke="currentColor"
            strokeWidth="1.65"
          />
          <rect
            x="3"
            y="11.25"
            width="5.75"
            height="5.75"
            rx="1.75"
            stroke="currentColor"
            strokeWidth="1.65"
          />
          <rect
            x="11.25"
            y="11.25"
            width="5.75"
            height="5.75"
            rx="1.75"
            stroke="currentColor"
            strokeWidth="1.65"
          />
        </svg>
      );
    default:
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className={cls}>
          <circle cx="10" cy="10" r="2.5" stroke="currentColor" strokeWidth="1.65" />
          <path
            d="M10 3.25v1.5M10 15.25v1.5M3.25 10h1.5M15.25 10h1.5M5.2 5.2l1.1 1.1M13.7 13.7l1.1 1.1M14.8 5.2l-1.1 1.1M6.3 13.7l-1.1 1.1"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
          />
        </svg>
      );
  }
}
