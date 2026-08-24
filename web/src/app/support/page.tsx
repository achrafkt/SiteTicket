import type { Metadata } from 'next';
import Link from 'next/link';
import Image from 'next/image';
import { ArrowLeft, Mail, Phone } from 'lucide-react';
import styles from './support.module.css';

export const metadata: Metadata = {
  title: 'Support — SiteTicket',
};

export default function SupportPage() {
  return (
    <main className={styles.viewport}>
      <section className={styles.card}>
        <div className={styles.brandBlock}>
          <Image
            src="/logo/logo-icon.png"
            alt="SiteTicket"
            width={56}
            height={56}
            className={styles.brandIcon}
            priority
          />
          <p className={styles.brandText}>SiteTicket</p>
        </div>

        <div className={styles.heading}>
          <h1>Support</h1>
          <p>Une question ou un problème technique ? Contactez-nous directement.</p>
        </div>

        <div className={styles.contactList}>
          <a href="mailto:support@siteticket.app" className={styles.contactLink}>
            <Mail size={18} />
            support@siteticket.app
          </a>
          <a href="tel:+212634557829" className={styles.contactLink}>
            <Phone size={18} />
            +212 6 34 55 78 29
          </a>
        </div>

        <Link href="/login" className={styles.backLink}>
          <ArrowLeft size={15} />
          Retour à la connexion
        </Link>
      </section>
    </main>
  );
}
