declare module "nodemailer" {
  export interface Transporter {
    sendMail(mailOptions: {
      from?: string;
      to: string | string[];
      subject: string;
      text?: string;
      html?: string;
    }): Promise<{ messageId?: string }>;
  }

  export function createTransport(options: {
    host: string;
    port: number;
    secure?: boolean;
    auth?: {
      user: string;
      pass: string;
    };
  }): Transporter;

  const nodemailer: {
    createTransport: typeof createTransport;
  };
  export default nodemailer;
}
