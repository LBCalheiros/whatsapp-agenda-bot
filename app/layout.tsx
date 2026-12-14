import type { Metadata, Viewport } from 'next';
import { JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';

const plusJakartaSans = Plus_Jakarta_Sans({
  variable: '--font-jakarta',
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
});

const jetBrainsMono = JetBrains_Mono({
  variable: '--font-jetbrains',
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Painel de Agenda · WhatsApp Bot',
  description: 'Gestão de agendamentos, disponibilidade e atendimento via WhatsApp.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html
      lang="pt-BR"
      suppressHydrationWarning
      className={`${plusJakartaSans.variable} ${jetBrainsMono.variable} h-full antialiased`}
    >
      <head>
        <meta name="theme-color" content="#f7f8fa" />
        <script
          dangerouslySetInnerHTML={{
            __html: `
              try {
                var tema = localStorage.getItem('tema');
                var escuro =
                  tema === 'escuro' ||
                  (!tema && window.matchMedia('(prefers-color-scheme: dark)').matches);

                document.documentElement.classList.toggle('dark', escuro);
                var meta = document.querySelector('meta[name="theme-color"]');
                if (meta) {
                  meta.setAttribute('content', escuro ? '#111317' : '#f7f8fa');
                }
              } catch (e) {}
            `,
          }}
        />
      </head>

      <body className="flex min-h-full flex-col bg-canvas text-tinta selection:bg-acento-suave selection:text-acento-suave-tinta">
        {children}
      </body>
    </html>
  );
}
