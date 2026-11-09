"use client";

import { useEffect, useState } from "react";
import type { Language } from "../lib/i18n";
import { Icon } from "./Icon";
import styles from "./HomePage.module.css";

const home = {
  tr: {
    language: "Dil", how: "Nasıl çalışır?", open: "İnceleme masasını aç", label: "FOTOĞRAF METADATA İNCELEYİCİSİ",
    title: ["Bir kare,", "görünenden fazlası."],
    intro: "Fotoğraflar konum, çekim zamanı ve cihaz bilgisi taşıyabilir. Paylaşmadan önce bu kayıtları incele, temizle ve doğrulanmış bir kopya indir.",
    sample: "ÖRNEK KARE", record: "ÖRNEK METADATA", device: "Cihaz", date: "Çekim tarihi", location: "GPS konumu", recorded: "Kayıtlı",
    process: "PAYLAŞMADAN ÖNCE", processTitle: "Fotoğraftan temiz kopyaya.",
    steps: [
      ["Fotoğrafı seç", "Tek bir JPEG, PNG veya WebP aç. Birden fazla JPEG için toplu modu kullan."],
      ["Kayıtları incele", "Cihazı, çekim zamanını ve varsa konum bilgisini gör."],
      ["Çıktıyı doğrula", "Bir temizleme profili seç, değişiklikleri karşılaştır ve doğrulanmış kopyayı indir."],
    ],
    privacyTitle: "JPEG’i tarayıcıda işle",
    privacy: "Tekli JPEG’de tarayıcı modunu seçtiğinde fotoğraf API’ye gönderilmez. Diğer biçimler ve gelişmiş işlemler için yerel API’yi kullanabilirsin.",
  },
  en: {
    language: "Language", how: "How it works", open: "Open inspection desk", label: "PHOTO METADATA INSPECTOR",
    title: ["One frame,", "more than meets the eye."],
    intro: "Photos can carry location, capture time and device details. Review those records, clean them up and download a verified copy before sharing.",
    sample: "SAMPLE FRAME", record: "SAMPLE METADATA", device: "Device", date: "Capture date", location: "GPS location", recorded: "Recorded",
    process: "BEFORE YOU SHARE", processTitle: "From photo to clean copy.",
    steps: [
      ["Choose a photo", "Open a JPEG, PNG or WebP. Use batch mode for multiple JPEGs."],
      ["Review the records", "See the device, capture time and any recorded location."],
      ["Verify the output", "Choose a cleaning profile, compare the changes and download the verified copy."],
    ],
    privacyTitle: "Process JPEGs in your browser",
    privacy: "Choose browser mode for a single JPEG to keep the photo out of the API. Use the local API for other formats and advanced operations.",
  },
};

export function HomePage() {
  const [language, setLanguage] = useState<Language>("tr");
  const t = home[language];

  useEffect(() => {
    try {
      if (localStorage.getItem("kontak-language") === "en") setLanguage("en");
    } catch { /* Storage may be unavailable. */ }
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  function chooseLanguage(next: Language) {
    setLanguage(next);
    try {
      localStorage.setItem("kontak-language", next);
    } catch { /* The in-page selection still works. */ }
  }

  return <div className={styles.home}>
    <header className={styles.header}>
      <div className={styles.container}>
        <a className="brand" href="/"><span className="brand-mark"><Icon name="scan" size={26} /></span>kontak</a>
        <a className={styles.navLink} href="#nasil">{t.how}</a>
        <div className="language-switch" role="group" aria-label={t.language}>
          <button type="button" lang="tr" aria-label="TR · Türkçe" aria-pressed={language === "tr"} onClick={() => chooseLanguage("tr")}>TR</button>
          <button type="button" lang="en" aria-label="EN · English" aria-pressed={language === "en"} onClick={() => chooseLanguage("en")}>EN</button>
        </div>
      </div>
    </header>
    <main className={styles.container}>
      <section className={styles.hero} aria-labelledby="home-title">
        <div className={styles.copy}>
          <p className={styles.kicker}><Icon name="scan" size={17} />{t.label}</p>
          <h1 id="home-title">{t.title[0]}{" "}<br /><span>{t.title[1]}</span></h1>
          <p className={styles.intro}>{t.intro}</p>
          <a className={styles.cta} href="/incele/">{t.open}<Icon name="arrow" size={20} /></a>
          <p className={styles.formats}>JPEG <span>·</span> PNG <span>·</span> WEBP</p>
        </div>
        <figure className={styles.specimen}>
          <figcaption><span>{t.sample} / 01</span><span>JPG</span></figcaption>
          <svg className={styles.landscape} viewBox="0 0 560 320" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
            <path fill="var(--cyan)" d="M0 0h560v320H0z" />
            <circle cx="370" cy="104" r="60" fill="var(--yellow)" />
            <path fill="var(--mint)" d="M0 225 132 132l74 49L303 98l118 111 62-46 77 51v106H0z" />
            <path fill="var(--blue)" d="M0 256 107 200l103 32 97-46 97 40 62-27 94 43v78H0z" />
            <path fill="var(--accent)" d="M0 270 110 237l100 31 118-29 101 36 68-29 63 22v52H0z" />
            <path fill="var(--ink)" d="M0 289c115-32 191 26 286 11 113-19 170-14 274-3v23H0z" />
            <path fill="none" stroke="var(--paper)" strokeWidth="2" d="M28 57V28h29m446 0h29v29M28 263v29h29m446 0h29v-29m-260-103h16m-8-8v16" />
          </svg>
          <div className={styles.record}>
            <p className={styles.kicker}>{t.record}<span>EXIF</span></p>
            <dl>
              <div><dt><Icon name="camera" size={16} />{t.device}</dt><dd>Fujifilm X-T5</dd></div>
              <div><dt><Icon name="clock" size={16} />{t.date}</dt><dd>18.09.2025</dd></div>
              <div><dt><Icon name="pin" size={16} />{t.location}</dt><dd>{t.recorded}</dd></div>
            </dl>
          </div>
        </figure>
      </section>
      <section className={styles.workflow} id="nasil" aria-labelledby="workflow-title">
        <p className={styles.kicker}>{t.process}</p>
        <h2 id="workflow-title">{t.processTitle}</h2>
        <ol>{t.steps.map(([title, detail], index) => <li key={title}>
          <span className={styles.index}>0{index + 1}</span><h3>{title}</h3><p>{detail}</p>
        </li>)}</ol>
      </section>
      <aside className={styles.privacy} aria-labelledby="home-privacy">
        <Icon name="shield" size={27} />
        <div><h2 id="home-privacy">{t.privacyTitle}</h2><p>{t.privacy}</p></div>
      </aside>
    </main>
    <footer className={styles.footer}><div className={styles.container}><strong>kontak</strong><a href="/incele/">{t.open}<Icon name="arrow" size={17} /></a></div></footer>
  </div>;
}
