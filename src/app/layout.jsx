import "./globals.css";
export const metadata = {
  title: { default: "SlotWise · A clearer academic week", template: "%s · SlotWise" },
  description:
    "SlotWise, a timetable and faculty leave recovery academic project for Lovely Professional University. Role-scoped synthetic demo.",
};
export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body className="flex min-h-dvh flex-col antialiased">
        <a href="#main-content" className="skip-link inline-link">
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
