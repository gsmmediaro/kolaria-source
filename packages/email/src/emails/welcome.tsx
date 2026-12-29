import { Body, Head, Html, Link, Preview, Text } from "react-email";

export const WelcomeEmail = () => (
  <Html>
    <Head />
    <Preview>Welcome to Kolaria</Preview>
    <Body>
      <Text>Thank you for signing up for Kolaria.</Text>
      <Text>
        For support or feedback, contact{" "}
        <Link href="mailto:gsmmedia.ro@gmail.com">gsmmedia.ro@gmail.com</Link>.
      </Text>
      <Text>Kolaria Support (GSM MEDIA S.R.L.)</Text>
      <Text>
        <Link href="https://kolaria.com/legal">Legal Notice</Link> |{" "}
        <Link href="https://kolaria.com/privacy">Privacy Policy</Link> |{" "}
        <Link href="https://kolaria.com/terms">Terms of Service</Link>
      </Text>
    </Body>
  </Html>
);
