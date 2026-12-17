import React, { useState, useEffect, useMemo } from 'react';
import {
  LayoutDashboard,
  PlusCircle,
  Receipt,
  Printer,
  BookOpen,
  FolderTree,
  PieChart as PieIcon,
  FileSpreadsheet,
  Archive,
  Database,
  Settings,
  Search,
  Filter,
  CheckCircle,
  AlertTriangle,
  FileText,
  Trash2,
  Edit,
  Eye,
  Download,
  Upload,
  RefreshCw,
  Plus,
  ArrowUpRight,
  ArrowDownRight,
  Building2,
  UserCheck,
  Users,
  Calendar,
  Wallet,
  ShieldCheck,
  ChevronRight,
  X,
  FilePlus,
  BarChart3,
  Check,
  ChevronDown,
  ArrowLeft,
  ClipboardList,
  UserPlus,
  FileUp,
  Loader2
} from 'lucide-react';

// ==========================================
// HELPER FUNCTIONS (TERBILANG & FORMATTERS)
// ==========================================

function angkaToTerbilang(num) {
  const angka = Math.floor(Math.abs(num));
  if (isNaN(angka) || angka === 0) return "Nol Rupiah";

  const satuan = ["", "Satu", "Dua", "Tiga", "Empat", "Lima", "Enam", "Tujuh", "Delapan", "Sembilan", "Sepuluh", "Sebelas"];

  function convert(n) {
    if (n < 12) return satuan[n];
    if (n < 20) return convert(n - 10) + " Belas";
    if (n < 100) return convert(Math.floor(n / 10)) + " Puluh " + convert(n % 10);
    if (n < 200) return "Seratus " + convert(n - 100);
    if (n < 1000) return convert(Math.floor(n / 100)) + " Ratus " + convert(n % 100);
    if (n < 2000) return "Seribu " + convert(n - 1000);
    if (n < 1000000) return convert(Math.floor(n / 1000)) + " Ribu " + convert(n % 1000);
    if (n < 1000000000) return convert(Math.floor(n / 1000000)) + " Juta " + convert(n % 1000000);
    if (n < 1000000000000) return convert(Math.floor(n / 1000000000)) + " Miliar " + convert(n % 1000000000);
    return "";
  }

  const result = convert(angka).replace(/\s+/g, ' ').trim();
  return result ? result + " Rupiah" : "Nol Rupiah";
}

const formatRupiah = (val) => {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0
  }).format(val || 0);
};

const formatDateIndonesian = (dateStr) => {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  return `${d.getDate().toString().padStart(2, '0')} ${months[d.getMonth()]} ${d.getFullYear()}`;
};

// ==========================================
// PDF BKU PARSER (PDF.JS CDN LOADER & EXTRACTOR)
// ==========================================
const parsePdfBkuFile = async (file, accounts) => {
  const loadPdfJs = () => {
    return new Promise((resolve, reject) => {
      if (window.pdfjsLib) {
        resolve(window.pdfjsLib);
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
      script.onload = () => {
        window.pdfjsLib.GlobalWorkerOptions.workerSrc =
          'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
        resolve(window.pdfjsLib);
      };
      script.onerror = () => reject(new Error('Gagal memuat pembaca PDF (pdf.js). Periksa koneksi internet Anda.'));
      document.head.appendChild(script);
    });
  };

  const pdfjsLib = await loadPdfJs();
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;

  const extractedRows = [];

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const textContent = await page.getTextContent();

    // Kelompokkan item teks berdasarkan koordinat Y (baris tabel)
    const linesMap = [];
    textContent.items.forEach((item) => {
      const str = item.str.trim();
      if (!str) return;
      const y = item.transform[5];
      const x = item.transform[4];

      let lineObj = linesMap.find((l) => Math.abs(l.y - y) < 4.5);
      if (!lineObj) {
        lineObj = { y, items: [] };
        linesMap.push(lineObj);
      }
      lineObj.items.push({ x, str });
    });

    // Urutkan baris dari atas ke bawah, dan kolom dari kiri ke kanan
    linesMap.sort((a, b) => b.y - a.y);
    linesMap.forEach((l) => {
      l.items.sort((a, b) => a.x - b.x);
      l.fullText = l.items.map((i) => i.str).join(' ');
    });

    // Gabungkan baris multi-line yang menjadi bagian dari satu transaksi BKU
    let currentTx = null;

    const finalizeCurrentTx = () => {
      if (!currentTx) return;
      const fullStr = currentTx.rawLines.join(' ');

      // Abaikan baris penerimaan dana (BBU / Terima Dana / Saldo Awal / Jasa Giro)
      if (/(\bBBU\d*\b|Terima Dana|Saldo Awal|Bunga Bank|Jasa Giro|Setor Tunai|Tarik Tunai)/i.test(fullStr)) {
        currentTx = null;
        return;
      }

      // Ekstrak Nomor Bukti langsung dari PDF BKU (misal BKU01, BKU-02, BNU01, BPU01, KWT..., SP2D...)
      const proofMatch = fullStr.match(/\b((?:BKU|BNU|BPU)[\/\-]?\d+|KWT[\/\-0-9A-Z]+|SP2D[\/\-0-9A-Z]+)\b/i);
      const bkuNo = proofMatch ? proofMatch[1].toUpperCase() : `BKU-${String(extractedRows.length + 1).padStart(2, '0')}`;

      // Ekstrak Kode Kegiatan (format XX.XX.XX misal 07.12.02, 06.05.08, 04.06.01)
      const activityMatch = fullStr.match(/\b(\d{2}\.\d{2}\.\d{2})\b/);
      const activityCode = activityMatch ? activityMatch[1] : '';

      // Ekstrak Kode Rekening (misal 5.1.02.01.01.0024 atau 5.2.02.05.02.0006)
      const accMatch = fullStr.match(/\b(5\.\d+\.\d+\.\d+\.\d+\.\d+)\b/);
      const accountCode = accMatch ? accMatch[1] : '5.1.02.01.01.0024';

      // Ekstrak angka nominal rupiah (format 1.500.000 atau 1,500,000 atau 1.500.000,00)
      const moneyMatches = fullStr.match(/\b\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{2})?\b/g) || [];
      const parsedNumbers = moneyMatches
        .map((m) => {
          // Hilangkan desimal ,00 atau .00 di akhir jika ada
          const cleaned = m.replace(/([.,]00)$/, '').replace(/[.,]/g, '');
          return parseInt(cleaned, 10) || 0;
        })
        .filter((n) => n >= 1000);

      // Di tabel BKU ARKAS, biasanya muncul: [Penerimaan (0)] [Pengeluaran] [Saldo]
      // Jika ada 2 angka besar di akhir baris (Pengeluaran & Saldo), angka pertama adalah Pengeluaran
      let amount = 0;
      if (parsedNumbers.length >= 2) {
        amount = parsedNumbers[0];
      } else if (parsedNumbers.length === 1) {
        amount = parsedNumbers[0];
      }

      // Bersihkan teks uraian dari tanggal, no bukti (BKU/BNU/BPU/KWT/SP2D), kode kegiatan, kode rekening, dan nominal
      let purpose = fullStr
        .replace(currentTx.rawDate, '')
        .replace(/\b((?:BKU|BNU|BPU)[\/\-]?\d+|KWT[\/\-0-9A-Z]+|SP2D[\/\-0-9A-Z]+)\b/gi, '')
        .replace(activityCode, '')
        .replace(accountCode, '')
        .replace(/\b\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{2})?\b/g, '')
        .replace(/\s+/g, ' ')
        .trim();

      if (purpose.length < 3) {
        const matchedAcc = accounts.find((a) => a.code === accountCode);
        purpose = matchedAcc ? matchedAcc.name.replace(/^\[.*?\]\s*/, '') : 'Pengeluaran BKU BOS';
      }

      // Deteksi otomatis apakah transaksi ke Perorangan (Honor / Transport / Narasumber)
      const isPerorangan = /(honor|honorarium|transport|narasumber|pelatih|operator|kebersihan|keamanan|upah|insentif)/i.test(purpose);

      if (amount > 0) {
        const matchedAcc = accounts.find((a) => a.code === accountCode);
        extractedRows.push({
          id: `PDF-BKU-${Date.now()}-${extractedRows.length}`,
          selected: true,
          date: currentTx.isoDate,
          activityCode,
          bkuNo,
          accountCode,
          accountName: matchedAcc ? matchedAcc.name : purpose,
          purpose: purpose.substring(0, 140),
          amount,
          recipientType: isPerorangan ? 'perorangan' : 'toko',
          recipientName: '',
          recipientTitle: isPerorangan ? 'Penerima Langsung' : 'Toko / Penyedia',
          individualRecipients: [],
          isUsed: false
        });
      }
      currentTx = null;
    };

    linesMap.forEach((line) => {
      const text = line.fullText;
      // Deteksi awal baris transaksi yang dimulai dengan Tanggal (DD-MM-YYYY atau DD/MM/YYYY atau YYYY-MM-DD)
      const dateMatch = text.match(/^(\d{2}[\/\-]\d{2}[\/\-]\d{4}|\d{4}[\/\-]\d{2}[\/\-]\d{2})\b/);
      if (dateMatch) {
        finalizeCurrentTx();
        const rawDate = dateMatch[1];
        let isoDate = new Date().toISOString().split('T')[0];
        if (/^\d{4}[\/\-]\d{2}[\/\-]\d{2}$/.test(rawDate)) {
          isoDate = rawDate.replace(/\//g, '-');
        } else {
          const parts = rawDate.split(/[\/\-]/);
          isoDate = `${parts[2]}-${parts[1]}-${parts[0]}`;
        }
        currentTx = {
          rawDate,
          isoDate,
          rawLines: [text]
        };
      } else if (currentTx) {
        // Hentikan penggabungan jika menyentuh footer halaman / tanda tangan
        if (/^(Jumlah|Total|Mengetahui|Kepala Sekolah|Bendahara|Halaman)/i.test(text)) {
          finalizeCurrentTx();
        } else {
          currentTx.rawLines.push(text);
        }
      }
    });

    finalizeCurrentTx();
  }

  return extractedRows;
};

// Fungsi Cetak via Jendela Baru
const triggerNativePrintWindow = (elementId, docTitle = 'Cetak Dokumen BOS') => {
  const sourceEl = document.getElementById(elementId);
  if (!sourceEl) return;

  const printWin = window.open('', '_blank', 'width=950,height=750');
  if (!printWin) {
    window.print();
    return;
  }

  printWin.document.write(`
    <!DOCTYPE html>
    <html>
      <head>
        <title>${docTitle}</title>
        <script src="https://cdn.tailwindcss.com"></script>
        <style>
          body { background: white !important; color: black !important; margin: 0; padding: 15px; }
          .printable-area { box-shadow: none !important; border: 1px solid #000 !important; margin-bottom: 20px; }
          .page-break { page-break-before: always; break-before: page; }
          @page { size: A4; margin: 1.2cm; }
        </style>
      </head>
      <body>
        ${sourceEl.innerHTML}
        <script>
          setTimeout(() => {
            window.focus();
            window.print();
          }, 800);
        </script>
      </body>
    </html>
  `);
  printWin.document.close();
};

// Generator PDF Murni (jsPDF) - Mendukung Kuitansi, Nota Dinas, dan Tanda Terima Perorangan
const generateDirectPDF = (txList, docType, settings, filename, setPdfLoading) => {
  if (!txList || txList.length === 0) return;
  if (setPdfLoading) setPdfLoading(true);

  const buildPDF = () => {
    try {
      const { jsPDF } = window.jspdf;
      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

      txList.forEach((tx, index) => {
        if (index > 0) doc.addPage();

        const bruto = Number(tx.amount) || 0;
        const tax = Number(tx.taxAmount) || 0;
        const netto = bruto - tax;
        const terbilangStr = tx.terbilangText || angkaToTerbilang(netto > 0 ? netto : bruto);

        if (docType === 'kuitansi') {
          doc.setDrawColor(0);
          doc.setLineWidth(0.5);
          doc.rect(14, 14, 182, 138);

          doc.setFont('helvetica', 'normal');
          doc.setFontSize(9);
          doc.text(`Tahun Anggaran : ${tx.year || settings.fiscalYear}`, 18, 22);
          doc.text(`Kode / Nama Program : Dana BOSP Reguler`, 18, 27);
          doc.text(`Kode Rekening : ${tx.accountCode}`, 18, 32);

          doc.setFont('helvetica', 'bold');
          doc.text(`Nomor Kuitansi : ${tx.receiptNo}`, 192, 22, { align: 'right' });
          doc.setFont('helvetica', 'normal');
          doc.text(`Nomor Buku : ${tx.bkuNo || 'BKU-001'}`, 192, 27, { align: 'right' });
          doc.text(`Metode : Non Tunai`, 192, 32, { align: 'right' });

          doc.line(14, 36, 196, 36);

          doc.setFont('helvetica', 'bold');
          doc.setFontSize(14);
          doc.text('KUITANSI', 105, 45, { align: 'center' });
          doc.line(91, 46.5, 119, 46.5);

          doc.setFontSize(9.5);
          doc.setFont('helvetica', 'normal');
          doc.text('Sudah terima dari', 18, 56);
          doc.setFont('helvetica', 'bold');
          doc.text(`: ${tx.sourceFund || `Bendahara Dana BOSP ${settings.schoolName}`}`, 58, 56);

          doc.setFont('helvetica', 'normal');
          doc.text('Jumlah Uang', 18, 63);
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(11);
          doc.text(`: ${formatRupiah(bruto)}`, 58, 63);

          doc.setFontSize(9.5);
          doc.setFont('helvetica', 'normal');
          doc.text('Terbilang', 18, 71);
          doc.setFillColor(245, 247, 250);
          doc.rect(60, 66.5, 132, 11, 'F');
          doc.setFont('times', 'italic');
          const splitTerbilang = doc.splitTextToSize(`(${terbilangStr})`, 128);
          doc.text(splitTerbilang, 62, 71);

          doc.setFont('helvetica', 'normal');
          doc.text('Buat Pembayaran', 18, 84);
          const splitPurpose = doc.splitTextToSize(`: ${tx.purpose}`, 132);
          doc.text(splitPurpose, 58, 84);

          doc.setFontSize(9);
          doc.text(`${settings.receiptCity || 'Barabai'}, ${formatDateIndonesian(tx.date)}`, 158, 99, { align: 'center' });
          doc.text('Yang Menerimakan,', 158, 104, { align: 'center' });
          doc.setFont('helvetica', 'bold');
          doc.text(`${tx.recipientName || '-'}`, 158, 120, { align: 'center' });
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8);
          doc.text(`${tx.recipientTitle || 'Penerima Pembayaran'}`, 158, 124, { align: 'center' });

          doc.line(14, 127, 196, 127);

          doc.setFontSize(8.5);
          doc.text('Mengetahui,', 55, 132, { align: 'center' });
          doc.setFont('helvetica', 'bold');
          doc.text('Kepala Sekolah', 55, 136, { align: 'center' });
          doc.text(`${settings.principalName}`, 55, 147, { align: 'center' });
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(7.5);
          doc.text(`NIP. ${settings.principalNip}`, 55, 150.5, { align: 'center' });

          doc.setFontSize(8.5);
          doc.text(`Lunas dibayar Non Tunai: ${formatDateIndonesian(tx.paymentDate || tx.date)}`, 150, 132, { align: 'center' });
          doc.setFont('helvetica', 'bold');
          doc.text(`Bendahara BOSP`, 150, 136, { align: 'center' });
          doc.text(`${settings.treasurerName}`, 150, 147, { align: 'center' });
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(7.5);
          doc.text(`NIP. ${settings.treasurerNip}`, 150, 150.5, { align: 'center' });

        } else if (docType === 'nota_dinas') {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(11);
          doc.text('PEMERINTAH KABUPATEN HULU SUNGAI TENGAH', 105, 18, { align: 'center' });
          doc.text('DINAS PENDIDIKAN', 105, 23, { align: 'center' });
          doc.setFontSize(13);
          doc.text((settings.schoolName || 'SD NEGERI 1 SUNGAI BULUH').toUpperCase(), 105, 29, { align: 'center' });
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8.5);
          doc.text('NSS: 101150606021 NIS: 10606021 NPSN: 30302409', 105, 34, { align: 'center' });
          doc.text('Jl. Ambawang Jurusan Amuntai Desa Sungai Buluh RT 03 RW 02 Kec. Labuan Amas Utara', 105, 38.5, { align: 'center' });

          doc.setLineWidth(0.8);
          doc.line(15, 42, 195, 42);
          doc.setLineWidth(0.3);
          doc.line(15, 43.2, 195, 43.2);

          // Tambahan Judul NOTA DINAS di bawah KOP Surat
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(13);
          doc.text('NOTA DINAS', 105, 50.5, { align: 'center' });
          doc.setLineWidth(0.5);
          doc.line(89, 51.8, 121, 51.8);

          doc.setFontSize(9.5);
          doc.setFont('helvetica', 'bold');
          doc.text('Kepada', 15, 59);
          doc.setFont('helvetica', 'normal');
          doc.text(`: Kepala Sekolah / Penanggung Jawab BOSP ${settings.schoolName}`, 42, 59);

          doc.setFont('helvetica', 'bold');
          doc.text('Dari', 15, 64.5);
          doc.setFont('helvetica', 'normal');
          doc.text(': Bendahara BOSP', 42, 64.5);

          doc.setFont('helvetica', 'bold');
          doc.text('Tanggal', 15, 70);
          doc.setFont('helvetica', 'normal');
          doc.text(`: ${formatDateIndonesian(tx.date)}`, 42, 70);

          doc.setFont('helvetica', 'bold');
          doc.text('Hal', 15, 75.5);
          doc.text(': Mohon persetujuan pembayaran', 42, 75.5);

          doc.line(15, 79, 195, 79);

          doc.setFont('helvetica', 'normal');
          const introLines = doc.splitTextToSize(`Mohon pembayaran sebesar ${terbilangStr} yang dibebankan pada:`, 180);
          doc.text(introLines, 15, 87);

          const startY = 95;
          doc.text('Pajak', 150, startY + 6, { align: 'center' });
          doc.text('Netto (Rp)', 180, startY + 6, { align: 'center' });

          doc.line(81, startY, 81, startY + 33);
          doc.line(106, startY, 106, startY + 33);
          doc.line(138, startY, 138, startY + 33);
          doc.line(163, startY, 163, startY + 33);

          doc.rect(15, startY + 9, 180, 16);
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8);
          const accText = doc.splitTextToSize(`${tx.accountCode} ${tx.accountName}`, 63);
          doc.text(accText, 17, startY + 14);
          doc.text(formatDateIndonesian(tx.date), 93.5, startY + 15, { align: 'center' });
          doc.text(formatRupiah(bruto), 136, startY + 15, { align: 'right' });
          doc.text(tax > 0 ? formatRupiah(tax) : 'Rp 0', 161, startY + 15, { align: 'right' });
          doc.setFont('helvetica', 'bold');
          doc.text(formatRupiah(netto), 193, startY + 15, { align: 'right' });

          doc.rect(15, startY + 25, 180, 8);
          doc.text('Total', 60, startY + 30.5, { align: 'center' });
          doc.text(formatRupiah(bruto), 136, startY + 30.5, { align: 'right' });
          doc.text(tax > 0 ? formatRupiah(tax) : 'Rp 0', 161, startY + 30.5, { align: 'right' });
          doc.text(formatRupiah(netto), 193, startY + 30.5, { align: 'right' });

          doc.setFont('helvetica', 'normal');
          doc.setFontSize(9.5);
          doc.text('Untuk Biaya tersebut dibebankan atas :', 15, 132);
          doc.text('Kode/Nama Program : Dana BOSP Reguler', 15, 137.5);
          doc.text('yang saldonya masih cukup tersedia.', 15, 146);
          doc.text('Demikian disampaikan selanjutnya, mohon pertimbangan Bapak/Ibu.', 15, 152);

          doc.text('Pemohon', 155, 168, { align: 'center' });
          doc.setFont('helvetica', 'bold');
          doc.text('Bendahara BOSP', 155, 173, { align: 'center' });
          doc.text(`${settings.treasurerName}`, 155, 195, { align: 'center' });
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8.5);
          doc.text(`NIP. ${settings.treasurerNip}`, 155, 200, { align: 'center' });

          doc.line(15, 212, 195, 212);
          doc.setFont('helvetica', 'bolditalic');
          doc.setFontSize(9.5);
          doc.text('Disposisi atasan / Penanggungjawab :', 15, 218);

        } else if (docType === 'tanda_terima') {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(12);
          doc.text('DAFTAR TANDA TERIMA PEMBAYARAN / UANG', 105, 18, { align: 'center' });
          doc.setFontSize(10);
          doc.text((settings.schoolName || 'SD NEGERI 1 SUNGAI BULUH').toUpperCase(), 105, 24, { align: 'center' });
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(9);
          doc.text(`Tahun Anggaran : ${tx.year || settings.fiscalYear}   |   Kode Rekening : ${tx.accountCode}`, 105, 29, { align: 'center' });

          doc.line(15, 33, 195, 33);

          doc.setFontSize(9.5);
          doc.text(`Keperluan / Uraian : ${tx.purpose}`, 15, 40);
          doc.text(`Nomor Kuitansi / BKU : ${tx.receiptNo} (${tx.bkuNo || 'BKU'})   |   Tanggal : ${formatDateIndonesian(tx.date)}`, 15, 46);

          const items = (tx.individualRecipients && tx.individualRecipients.length > 0)
            ? tx.individualRecipients
            : [{ id: '1', name: tx.recipientName || '-', role: tx.recipientTitle || 'Penerima', qtyDesc: '1 Paket / Keg', amount: bruto }];

          let yPos = 53;
          doc.setFillColor(240, 244, 248);
          doc.rect(15, yPos, 180, 9, 'FD');
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(8.5);
          doc.text('No', 20, yPos + 6, { align: 'center' });
          doc.text('Nama Penerima', 53, yPos + 6, { align: 'center' });
          doc.text('Jabatan / Keterangan', 98, yPos + 6, { align: 'center' });
          doc.text('Jumlah Diterima', 138, yPos + 6, { align: 'center' });
          doc.text('Tanda Tangan', 176, yPos + 6, { align: 'center' });

          doc.line(25, yPos, 25, yPos + 9);
          doc.line(80, yPos, 80, yPos + 9);
          doc.line(118, yPos, 118, yPos + 9);
          doc.line(158, yPos, 158, yPos + 9);

          yPos += 9;
          let sumTotal = 0;

          items.forEach((p, i) => {
            const rowH = 12;
            const amt = Number(p.amount) || 0;
            sumTotal += amt;

            doc.rect(15, yPos, 180, rowH);
            doc.line(25, yPos, 25, yPos + rowH);
            doc.line(80, yPos, 80, yPos + rowH);
            doc.line(118, yPos, 118, yPos + rowH);
            doc.line(158, yPos, 158, yPos + rowH);

            doc.setFont('helvetica', 'normal');
            doc.setFontSize(8.5);
            doc.text(`${i + 1}`, 20, yPos + 7, { align: 'center' });
            doc.setFont('helvetica', 'bold');
            doc.text(doc.splitTextToSize(p.name || '-', 52), 27, yPos + 5);
            doc.setFont('helvetica', 'normal');
            doc.text(doc.splitTextToSize(`${p.role || '-'} ${p.qtyDesc ? `(${p.qtyDesc})` : ''}`, 35), 82, yPos + 5);
            doc.setFont('helvetica', 'bold');
            doc.text(formatRupiah(amt), 156, yPos + 7, { align: 'right' });

            doc.setFont('helvetica', 'normal');
            doc.setFontSize(7.5);
            if ((i + 1) % 2 === 1) {
              doc.text(`${i + 1}. ......................`, 160, yPos + 5);
            } else {
              doc.text(`${i + 1}. ......................`, 175, yPos + 9);
            }

            yPos += rowH;
          });

          doc.rect(15, yPos, 180, 9);
          doc.line(118, yPos, 118, yPos + 9);
          doc.line(158, yPos, 158, yPos + 9);
          doc.setFont('helvetica', 'bold');
          doc.text('TOTAL JUMLAH DITERIMA', 66, yPos + 6, { align: 'center' });
          doc.text(formatRupiah(sumTotal), 156, yPos + 6, { align: 'right' });

          yPos += 18;
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(9);
          doc.text('Mengetahui,', 50, yPos, { align: 'center' });
          doc.setFont('helvetica', 'bold');
          doc.text('Kepala Sekolah', 50, yPos + 5, { align: 'center' });
          doc.text(`${settings.principalName}`, 50, yPos + 24, { align: 'center' });
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8);
          doc.text(`NIP. ${settings.principalNip}`, 50, yPos + 28.5, { align: 'center' });

          doc.setFontSize(9);
          doc.text(`${settings.receiptCity || 'Barabai'}, ${formatDateIndonesian(tx.date)}`, 155, yPos, { align: 'center' });
          doc.setFont('helvetica', 'bold');
          doc.text('Bendahara BOSP', 155, yPos + 5, { align: 'center' });
          doc.text(`${settings.treasurerName}`, 155, yPos + 24, { align: 'center' });
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8);
          doc.text(`NIP. ${settings.treasurerNip}`, 155, yPos + 28.5, { align: 'center' });
        }
      });

      doc.save(filename);
    } catch (err) {
      console.error("PDF Generation Error:", err);
      alert("Terjadi kesalahan saat menyusun PDF: " + err.message);
    } finally {
      if (setPdfLoading) setPdfLoading(false);
    }
  };

  if (window.jspdf && window.jspdf.jsPDF) {
    buildPDF();
  } else {
    const script = document.createElement('script');
    script.src = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
    script.onload = buildPDF;
    script.onerror = () => {
      if (setPdfLoading) setPdfLoading(false);
      alert("Gagal memuat generator PDF. Periksa koneksi internet Anda.");
    };
    document.head.appendChild(script);
  }
};

function SchoolLogoIcon({ className = "w-9 h-9" }) {
  return (
    <svg viewBox="0 0 200 200" className={className} xmlns="http://www.w3.org/2000/svg">
      <defs>
        <path id="textPathOuter" d="M 12,100 A 88,88 0 1,1 188,100" />
        <path id="textPathBottom" d="M 180,100 A 80,80 0 0,1 20,100" />
      </defs>
      <circle cx="100" cy="100" r="96" fill="#FFFFFF" stroke="#0F172A" strokeWidth="4" />
      <circle cx="100" cy="100" r="88" fill="none" stroke="#0F172A" strokeWidth="1.5" />
      <circle cx="100" cy="100" r="68" fill="none" stroke="#0F172A" strokeWidth="2" />
      <text fontSize="10.5" fontWeight="800" fill="#0F172A" letterSpacing="0.4">
        <textPath href="#textPathOuter" startOffset="50%" textAnchor="middle">PEMERINTAH KABUPATEN</textPath>
      </text>
      <text fontSize="10" fontWeight="800" fill="#0F172A" letterSpacing="0.4">
        <textPath href="#textPathBottom" startOffset="50%" textAnchor="middle">SDN 1 SUNGAI BULUH</textPath>
      </text>
      <path d="M 28 100 l 3 -6 l 6.5 0 l -5 4 l 2 6.5 l -5.5 -4 l -5.5 4 l 2 -6.5 z" fill="#0F172A" />
      <path d="M 172 100 l 3 -6 l 6.5 0 l -5 4 l 2 6.5 l -5.5 -4 l -5.5 4 l 2 -6.5 z" fill="#0F172A" />
      <path d="M 135 92 C 135 125 110 142 75 142 C 98 140 120 126 128 108 C 132 99 132 92 135 92 Z" fill="#F59E0B" stroke="#D97706" strokeWidth="1" />
      <path d="M 72 136 C 110 140 142 120 142 90 C 142 70 125 50 100 50 C 128 55 138 78 130 105 C 120 126 92 134 72 136 Z" fill="#FBBF24" />
      <polygon points="100,55 130,80 120,80 120,108 80,108 80,80 70,80" fill="#2563EB" stroke="#1D4ED8" strokeWidth="2" strokeLinejoin="round" />
      <polygon points="100,60 122,78 114,78 114,104 86,104 86,78 78,78" fill="#3B82F6" />
      <circle cx="100" cy="88" r="9" fill="#FFFFFF" stroke="#1D4ED8" strokeWidth="1.5" />
      <path d="M 96 88 L 100 82 L 104 88 L 100 93 Z" fill="#2563EB" />
      <g stroke="#0F172A" strokeWidth="1.5" fill="none">
        <path d="M 46 80 Q 42 95 48 115" />
        <path d="M 43 85 C 38 83 38 88 44 91" fill="#10B981" />
        <path d="M 45 95 C 40 93 40 98 46 101" fill="#10B981" />
        <path d="M 47 105 C 42 103 42 108 48 111" fill="#10B981" />
        <path d="M 154 80 Q 158 95 152 115" />
        <path d="M 157 85 C 162 83 162 88 156 91" fill="#10B981" />
        <path d="M 155 95 C 160 93 160 98 154 101" fill="#10B981" />
        <path d="M 153 105 C 158 103 158 108 152 111" fill="#10B981" />
      </g>
    </svg>
  );
}

const DEFAULT_SETTINGS = {
  schoolName: "SD Negeri 1 Sungai Buluh",
  fiscalYear: "2026",
  treasurerName: "Arifin M., S.Pd.",
  treasurerNip: "19960612 202012 1 012",
  principalName: "Aulia Rahmi, S.Pd.",
  principalNip: "19900129 201503 2 005",
  receiptCity: "Barabai",
  fundSource: "Dana BOSP / BOS Reguler",
  paguBOS: 163560000,
  logoUrl: "",
  kopSuratLogoUrl: "https://tse2.mm.bing.net/th/id/OIP.8Tgt0pqtLdmhQ6pGtTkiIAHaE8?r=0&pid=Api&h=220&P=0"
};

const DEFAULT_ACCOUNTS = [
  { id: "A01", code: "5.1.02.02.01.0013", name: "[07.12.02] Operator Sekolah", group: "Belanja Honorarium", budget: 18000000 },
  { id: "A02", code: "5.1.02.02.01.0013", name: "[07.12.04] Tenaga Kebersihan", group: "Belanja Honorarium", budget: 4800000 },
  { id: "A03", code: "5.1.02.02.01.0013", name: "[07.12.04] Tenaga Keamanan Sekolah", group: "Belanja Honorarium", budget: 4800000 },
  { id: "A04", code: "5.1.02.01.01.0052", name: "[04.06.01] Konsumsi-Makan Minum", group: "Belanja Barang dan Jasa", budget: 5457000 },
  { id: "A05", code: "5.1.02.01.01.0052", name: "[03.03.15] Makanan dan Minuman Sosialisasi/Rapat-Snack (Kudapan)", group: "Belanja Barang dan Jasa", budget: 4483300 },
  { id: "A06", code: "5.1.02.02.01.0061", name: "[06.07.01] Listrik-", group: "Belanja Operasional", budget: 1155000 },
  { id: "A07", code: "5.2.02.05.02.0006", name: "[05.08.02] Speaker Portable 160 Watt 15 Inch", group: "Belanja Modal", budget: 5500000 },
  { id: "A08", code: "5.1.02.02.01.0042", name: "[05.08.04] Biaya Transfer IBB", group: "Belanja Operasional", budget: 260000 },
  { id: "A09", code: "5.1.02.01.01.0074", name: "[05.08.04] Pakaian Adat-Kain + Upah", group: "Belanja Barang dan Jasa", budget: 2500000 },
  { id: "A10", code: "5.1.02.04.01.0003", name: "[04.06.07] Transport Kec. LAU ke Desa (PP)-Desa Sungai Buluh", group: "Belanja Perjalanan Dinas", budget: 600000 },
  { id: "A11", code: "5.1.02.04.01.0003", name: "[04.06.02] Transport Kec. LAU ke Desa (PP)-Desa Sungai Buluh", group: "Belanja Perjalanan Dinas", budget: 3000000 },
  { id: "A12", code: "5.1.02.04.01.0003", name: "[04.06.07] Biaya Transport-Dalam Kabupaten", group: "Belanja Perjalanan Dinas", budget: 900000 },
  { id: "A13", code: "5.1.02.01.01.0024", name: "[06.05.08] Kertas HVS-A4 70 gram", group: "Belanja Barang dan Jasa", budget: 405000 },
  { id: "A14", code: "5.1.02.01.01.0024", name: "[06.05.08] Kertas HVS-70 Gram F4", group: "Belanja Barang dan Jasa", budget: 540000 },
  { id: "A15", code: "5.1.02.01.01.0024", name: "[06.05.08] Tinta Printer-Warna", group: "Belanja Barang dan Jasa", budget: 776000 },
  { id: "A16", code: "5.2.02.10.01.0002", name: "[05.08.02] Laptop-Spek Setara Core i7/Ryzen 7", group: "Belanja Modal", budget: 17000000 },
  { id: "A17", code: "5.1.02.02.01.0063", name: "[06.07.05] Belanja Internet-Nilai", group: "Belanja Operasional", budget: 4312150 },
  { id: "A18", code: "5.1.02.02.01.0011", name: "[03.03.06] Honorarium Pengajar (Ekskul)", group: "Belanja Honorarium", budget: 3000000 },
  { id: "A19", code: "5.1.02.02.01.0003", name: "[08.06.01] Honor Narasumber", group: "Belanja Honorarium", budget: 300000 }
];

const DEFAULT_PLANNED_BKU = [
  {
    id: "PLAN-001",
    date: "2026-07-25",
    bkuNo: "BKU04",
    accountCode: "5.1.02.02.01.0013",
    accountName: "[07.12.02] Operator Sekolah",
    purpose: "Honorarium Operator Sekolah Bulan Juli 2026",
    amount: 1500000,
    recipientType: "perorangan",
    recipientName: "Muhammad Rizki, S.Kom",
    recipientTitle: "Operator Dapodik Sekolah",
    individualRecipients: [
      { id: "ir-1", name: "Muhammad Rizki, S.Kom", role: "Operator Sekolah", qtyDesc: "1 Bulan (Juli 2026)", amount: 1500000 }
    ],
    isUsed: false
  },
  {
    id: "PLAN-002",
    date: "2026-07-28",
    bkuNo: "BKU05",
    accountCode: "5.1.02.04.01.0003",
    accountName: "[04.06.07] Biaya Transport-Dalam Kabupaten",
    purpose: "Transport Rapat Koordinasi Kepala Sekolah & Bendahara BOS di Dinas Pendidikan",
    amount: 300000,
    recipientType: "perorangan",
    recipientName: "Aulia Rahmi, S.Pd. dkk (2 Orang)",
    recipientTitle: "Peserta Rakor BOS",
    individualRecipients: [
      { id: "ir-2a", name: "Aulia Rahmi, S.Pd.", role: "Kepala Sekolah", qtyDesc: "1 Kali PP", amount: 150000 },
      { id: "ir-2b", name: "Arifin M., S.Pd.", role: "Bendahara BOS", qtyDesc: "1 Kali PP", amount: 150000 }
    ],
    isUsed: false
  }
];

const DEFAULT_INFLOWS = [
  { id: "INF-001", year: "2026", date: "2026-01-20", proofNo: "BBU01", description: "Terima Dana BOSP Tahap 1 2026", amount: 81780000 },
  { id: "INF-002", year: "2026", date: "2026-08-06", proofNo: "BBU02", description: "Terima Dana BOSP Tahap 2 2026", amount: 81774847 }
];

const SAMPLE_TEST_TRANSACTION = {
  id: "TX-1001",
  year: "2026",
  receiptNo: "KWT/2026/07/0001",
  bkuNo: "BKU-001",
  date: "2026-07-07",
  accountCode: "5.1.02.02.01.0061",
  accountName: "Belanja Tagihan Listrik",
  expenseGroup: "Belanja Operasional",
  sourceFund: "Bendahara Dana BOSP SD Negeri 1 Sungai Buluh",
  amount: 103250,
  taxAmount: 0,
  terbilangText: "Seratus Tiga Ribu Dua Ratus Lima Puluh Rupiah",
  purpose: "Pembayaran Token Listrik",
  providerName: "PLN Postpaid / Toko Siti Jubaidah",
  providerAddress: "Barabai, Hulu Sungai Tengah",
  notes: "Pembayaran token listrik ruang kantor & kelas utama",
  recipientType: "toko",
  recipientName: "Siti Jubaidah",
  recipientTitle: "Pengelola Toko PLN / Agen",
  individualRecipients: [],
  paymentDate: "2026-07-07",
  paymentMethod: "Non Tunai (Transfer / SiPLah)",
  proofFiles: [
    { id: "f1", name: "Nota_Token_Listrik_PLN.jpg", type: "image/jpeg", size: "245 KB", url: "https://images.unsplash.com/photo-1554224155-8d04cb21cd6c?auto=format&fit=crop&w=500&q=80" }
  ],
  status: "Final",
  createdAt: "2026-07-07T08:30:00Z"
};

const SECOND_TEST_TRANSACTION = {
  id: "TX-1002",
  year: "2026",
  receiptNo: "KWT/2026/07/0002",
  bkuNo: "BKU-002",
  date: "2026-07-12",
  accountCode: "5.1.02.01.01.0024",
  accountName: "Belanja Alat Tulis Kantor",
  expenseGroup: "Belanja Barang dan Jasa",
  sourceFund: "Bendahara Dana BOSP SD Negeri 1 Sungai Buluh",
  amount: 2450000,
  taxAmount: 0,
  terbilangText: "Dua Juta Empat Ratus Lima Puluh Ribu Rupiah",
  purpose: "Pembelian Kertas HVS A4, F4, Tinta Printer, dan Spidol",
  providerName: "CV Murakata Jaya",
  providerAddress: "Jl. Murakata No. 45 Barabai",
  notes: "Kebutuhan ATK Administrasi Ujian Semester",
  recipientType: "toko",
  recipientName: "Hj. Erlina",
  recipientTitle: "Direktur CV Murakata Jaya",
  individualRecipients: [],
  paymentDate: "2026-07-12",
  paymentMethod: "Non Tunai (Transfer / SiPLah)",
  proofFiles: [],
  status: "Final",
  createdAt: "2026-07-12T10:15:00Z"
};

const THIRD_TEST_TRANSACTION = {
  id: "TX-1003",
  year: "2026",
  receiptNo: "KWT/2026/07/0003",
  bkuNo: "BKU-003",
  date: "2026-07-18",
  accountCode: "5.1.02.02.01.0011",
  accountName: "[03.03.06] Honorarium Pengajar (Ekskul)",
  expenseGroup: "Belanja Honorarium",
  sourceFund: "Bendahara Dana BOSP SD Negeri 1 Sungai Buluh",
  amount: 600000,
  taxAmount: 0,
  terbilangText: "Enam Ratus Ribu Rupiah",
  purpose: "Honorarium Pelatih Ekstrakurikuler Pramuka & Habsyi Bulan Juli",
  providerName: "-",
  providerAddress: "Sungai Buluh",
  notes: "Pembayaran honor pelatih ekskul langsung ke penerima",
  recipientType: "perorangan",
  recipientName: "Ahmad Fauzi, S.Pd. dkk (2 Orang)",
  recipientTitle: "Pelatih Ekstrakurikuler",
  individualRecipients: [
    { id: "p-101", name: "Ahmad Fauzi, S.Pd.", role: "Pelatih Pramuka", qtyDesc: "4 Pertemuan", amount: 300000 },
    { id: "p-102", name: "Siti Rahmah", role: "Pelatih Maulid Habsyi", qtyDesc: "4 Pertemuan", amount: 300000 }
  ],
  paymentDate: "2026-07-18",
  paymentMethod: "Non Tunai (Transfer / SiPLah)",
  proofFiles: [],
  status: "Final",
  createdAt: "2026-07-18T11:00:00Z"
};

// ==========================================
// CUSTOM HOOK: SAFE LOCAL STORAGE
// ==========================================
function useSafeLocalStorage(key, initialValue, migrationLogic = null) {
  const [storedValue, setStoredValue] = useState(() => {
    try {
      const item = window.localStorage.getItem(key);
      if (item) return JSON.parse(item);
      if (migrationLogic) return migrationLogic();
      return initialValue;
    } catch (error) {
      console.error(`Error reading localStorage key "${key}":`, error);
      return initialValue;
    }
  });

  const setValue = (value) => {
    try {
      const valueToStore = value instanceof Function ? value(storedValue) : value;
      setStoredValue(valueToStore);
      window.localStorage.setItem(key, JSON.stringify(valueToStore));
    } catch (error) {
      console.error(`Error setting localStorage key "${key}":`, error);
    }
  };

  return [storedValue, setValue];
}

// ==========================================
// NAVIGATION COMPONENT
// ==========================================
function NavItem({ id, label, icon: Icon, activeTab, setActiveTab, sidebarOpen, badge, count }) {
  const isActive = activeTab === id;

  const renderIcon = () => {
    if (!Icon) return null;
    if (React.isValidElement(Icon)) {
      return React.cloneElement(Icon, {
        className: `w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-slate-400'} ${Icon.props?.className || ''}`
      });
    }
    if (typeof Icon === 'function' || (typeof Icon === 'object' && Icon !== null)) {
      const Component = Icon;
      return <Component className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-slate-400'}`} />;
    }
    return null;
  };

  return (
    <button
      onClick={() => setActiveTab(id)}
      className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-semibold transition ${
        isActive
          ? 'bg-gradient-to-r from-indigo-600 to-indigo-700 text-white shadow-md shadow-indigo-950/50'
          : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/60'
      }`}
      title={!sidebarOpen ? label : undefined}
    >
      <div className="flex items-center space-x-3">
        {renderIcon()}
        {sidebarOpen && <span className="truncate">{label}</span>}
      </div>
      {sidebarOpen && badge && (
        <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
          {badge}
        </span>
      )}
      {sidebarOpen && count !== undefined && (
        <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-slate-800 text-slate-300 border border-slate-700">
          {count}
        </span>
      )}
    </button>
  );
}

// ==========================================
// MAIN APP COMPONENT
// ==========================================
export default function App() {
  const [activeTab, setActiveTab] = useSafeLocalStorage('bos_active_tab', 'dashboard');
  const [sidebarOpen, setSidebarOpen] = useSafeLocalStorage('bos_sidebar_open', true);
  const [selectedYear, setSelectedYear] = useSafeLocalStorage('bos_selected_year', '2026');

  const [settings, setSettings] = useSafeLocalStorage('bos_settings_v3', DEFAULT_SETTINGS);
  const [transactions, setTransactions] = useSafeLocalStorage('bos_transactions', [SAMPLE_TEST_TRANSACTION, SECOND_TEST_TRANSACTION, THIRD_TEST_TRANSACTION]);
  const [accounts, setAccounts] = useSafeLocalStorage('bos_arkas_accounts_v5', DEFAULT_ACCOUNTS);
  const [plannedBkuItems, setPlannedBkuItems] = useSafeLocalStorage('bos_planned_bku_v1', DEFAULT_PLANNED_BKU);
  const [inflows, setInflows] = useSafeLocalStorage('bos_inflows', DEFAULT_INFLOWS);
  const [receiptCounter, setReceiptCounter] = useSafeLocalStorage('bos_receipt_seq', 4);

  const [printModalConfig, setPrintModalConfig] = useState(null);
  const [viewProofModal, setViewProofModal] = useState(null);
  const [editingTx, setEditingTx] = useState(null);
  const [selectedPlanForInput, setSelectedPlanForInput] = useState(null);
  const [postSaveSuccessTx, setPostSaveSuccessTx] = useState(null);
  const [inflowModalOpen, setInflowModalOpen] = useState(false);
  const [deleteConfirmTx, setDeleteConfirmTx] = useState(null);

  const yearTransactions = useMemo(() => {
    return transactions.filter(t => t.year === selectedYear && t.status !== 'Dibatalkan');
  }, [transactions, selectedYear]);

  const yearInflows = useMemo(() => {
    return inflows.filter(i => i.year === selectedYear);
  }, [inflows, selectedYear]);

  const totalSpent = useMemo(() => {
    return yearTransactions.reduce((acc, curr) => acc + (Number(curr.amount) || 0), 0);
  }, [yearTransactions]);

  const totalInflow = useMemo(() => {
    return yearInflows.reduce((acc, curr) => acc + (Number(curr.amount) || 0), 0);
  }, [yearInflows]);

  const pagu = settings.paguBOS || 163560000;
  const remainingBudget = pagu - totalSpent;
  const realizationPct = pagu > 0 ? ((totalSpent / pagu) * 100).toFixed(1) : 0;

  const handleResetData = () => {
    if (window.confirm("Apakah Anda yakin ingin mengembalikan seluruh data ke standar awal?")) {
      setSettings(DEFAULT_SETTINGS);
      setTransactions([SAMPLE_TEST_TRANSACTION, SECOND_TEST_TRANSACTION, THIRD_TEST_TRANSACTION]);
      setAccounts(DEFAULT_ACCOUNTS);
      setPlannedBkuItems(DEFAULT_PLANNED_BKU);
      setInflows(DEFAULT_INFLOWS);
      setReceiptCounter(4);
      alert("Data berhasil direset ke kondisi awal.");
    }
  };

  const pendingBkuCount = plannedBkuItems.filter(p => !p.isUsed).length;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans antialiased selection:bg-indigo-600 selection:text-white">
      <style>{`
        @media print {
          html, body, #root, main, .min-h-screen, .overflow-hidden, .overflow-y-auto, div {
            height: auto !important;
            overflow: visible !important;
            position: static !important;
          }
          body { background: white !important; color: black !important; }
          .no-print { display: none !important; }
          .print-only { display: block !important; }
          .printable-area {
            position: static !important;
            width: 100% !important;
            margin: 0 !important;
            padding: 0 !important;
            background: white !important;
            color: black !important;
            box-shadow: none !important;
            border: none !important;
          }
          .page-break {
            page-break-before: always;
            break-before: page;
          }
          @page { size: A4; margin: 1.5cm; }
        }
        .print-only { display: none; }
      `}</style>

      {/* TOP HEADER */}
      <header className="no-print bg-slate-900/90 backdrop-blur border-b border-slate-800 sticky top-0 z-40 px-4 py-3 flex items-center justify-between shadow-lg">
        <div className="flex items-center space-x-3">
          <button
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition"
            title="Toggle Sidebar"
          >
            <FolderTree className="w-5 h-5" />
          </button>
          <div className="flex items-center space-x-2.5">
            {settings.logoUrl ? (
              <img src={settings.logoUrl} alt="Logo Sekolah" className="w-9 h-9 rounded-full object-contain bg-white p-0.5 shadow-md shrink-0 border border-slate-700" />
            ) : (
              <SchoolLogoIcon className="w-9 h-9 shrink-0 drop-shadow-md" />
            )}
            <div>
              <h1 className="font-bold text-slate-100 text-sm leading-tight uppercase tracking-wider">
                SISTEM ADMINISTRASI BENDAHARA BOS
              </h1>
              <p className="text-xs text-indigo-400 font-medium">
                {settings.schoolName} &bull; T.A. {selectedYear}
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center space-x-3">
          <div className="flex items-center bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-xs">
            <Calendar className="w-3.5 h-3.5 text-indigo-400 mr-1.5" />
            <span className="text-slate-400 mr-2 hidden sm:inline">Tahun Anggaran:</span>
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              className="bg-transparent text-white font-semibold outline-none cursor-pointer"
            >
              <option value="2025" className="bg-slate-800">2025</option>
              <option value="2026" className="bg-slate-800">2026</option>
              <option value="2027" className="bg-slate-800">2027</option>
            </select>
          </div>

          <button
            onClick={() => { setEditingTx(null); setSelectedPlanForInput(null); setActiveTab('input_pengeluaran'); }}
            className="flex items-center space-x-1.5 bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-500 hover:to-emerald-400 text-white px-3.5 py-1.5 rounded-lg text-xs font-semibold shadow-md shadow-emerald-950/30 transition transform active:scale-95"
          >
            <PlusCircle className="w-4 h-4" />
            <span>+ Buat Kuitansi</span>
          </button>
        </div>
      </header>

      {/* MAIN CONTAINER */}
      <div className="flex-1 flex overflow-hidden">
        <aside
          className={`no-print bg-slate-900/95 border-r border-slate-800 transition-all duration-300 flex flex-col z-30 ${
            sidebarOpen ? 'w-64' : 'w-16'
          }`}
        >
          <div className="p-3 border-b border-slate-800/80 flex items-center justify-between">
            {sidebarOpen && <span className="text-xs font-semibold text-slate-400 uppercase tracking-widest">Navigasi Utama</span>}
          </div>

          <nav className="flex-1 overflow-y-auto p-2 space-y-1">
            <NavItem id="dashboard" label="Dashboard Utama" icon={LayoutDashboard} activeTab={activeTab} setActiveTab={setActiveTab} sidebarOpen={sidebarOpen} />
            <NavItem id="master_rekening" label="Master Rekening & Impor BKU" icon={FolderTree} activeTab={activeTab} setActiveTab={setActiveTab} sidebarOpen={sidebarOpen} count={pendingBkuCount > 0 ? pendingBkuCount : undefined} />
            <NavItem id="input_pengeluaran" label="Buat Kuitansi & Tanda Terima" icon={PlusCircle} activeTab={activeTab} setActiveTab={setActiveTab} sidebarOpen={sidebarOpen} badge="Pilih BKU" />
            <NavItem id="data_transaksi" label="Data Transaksi" icon={FileText} activeTab={activeTab} setActiveTab={setActiveTab} sidebarOpen={sidebarOpen} count={yearTransactions.length} />
            <NavItem id="cetak_kuitansi" label="Cetak Kuitansi, Nota & T.Terima" icon={Printer} activeTab={activeTab} setActiveTab={setActiveTab} sidebarOpen={sidebarOpen} />
            <NavItem id="buku_kas" label="Buku Kas Digital (BKU)" icon={BookOpen} activeTab={activeTab} setActiveTab={setActiveTab} sidebarOpen={sidebarOpen} />
            <NavItem id="rekap_anggaran" label="Rekapitulasi Anggaran" icon={PieIcon} activeTab={activeTab} setActiveTab={setActiveTab} sidebarOpen={sidebarOpen} />
            <NavItem id="laporan_bos" label="Laporan BOS Official" icon={FileSpreadsheet} activeTab={activeTab} setActiveTab={setActiveTab} sidebarOpen={sidebarOpen} />
            <NavItem id="arsip_dokumen" label="Arsip Dokumen Vault" icon={Archive} activeTab={activeTab} setActiveTab={setActiveTab} sidebarOpen={sidebarOpen} />

            <div className="pt-3 pb-1">
              <div className={`border-t border-slate-800 ${sidebarOpen ? 'mx-2' : 'mx-1'}`} />
            </div>

            <NavItem id="backup_restore" label="Backup & Restore" icon={Database} activeTab={activeTab} setActiveTab={setActiveTab} sidebarOpen={sidebarOpen} />
            <NavItem id="pengaturan" label="Pengaturan Sekolah" icon={Settings} activeTab={activeTab} setActiveTab={setActiveTab} sidebarOpen={sidebarOpen} />
          </nav>

          {sidebarOpen && (
            <div className="p-3 border-t border-slate-800 bg-slate-950/50">
              <div className="flex items-center space-x-2.5">
                <div className="w-8 h-8 rounded-full bg-indigo-900/80 border border-indigo-700 flex items-center justify-center text-xs font-bold text-indigo-300">
                  AM
                </div>
                <div className="overflow-hidden">
                  <p className="text-xs font-semibold text-slate-200 truncate">{settings.treasurerName}</p>
                  <p className="text-[10px] text-slate-400 truncate">Bendahara BOS</p>
                </div>
              </div>
            </div>
          )}
        </aside>

        {/* MAIN WORKSPACE */}
        <main className="flex-1 overflow-y-auto bg-slate-950 p-4 md:p-6 relative">
          {activeTab === 'dashboard' && (
            <DashboardView
              settings={settings}
              transactions={yearTransactions}
              plannedBkuItems={plannedBkuItems}
              pagu={pagu}
              totalSpent={totalSpent}
              remainingBudget={remainingBudget}
              realizationPct={realizationPct}
              setActiveTab={setActiveTab}
              setPrintModalTx={(tx, type = 'kuitansi') => setPrintModalConfig({ tx, initialDocType: type })}
              onSelectPlanToCreate={(plan) => {
                setEditingTx(null);
                setSelectedPlanForInput(plan);
                setActiveTab('input_pengeluaran');
              }}
            />
          )}

          {activeTab === 'input_pengeluaran' && (
            <InputExpenseView
              key={editingTx ? editingTx.id : selectedPlanForInput ? selectedPlanForInput.id : `new-tx-${receiptCounter}-${selectedYear}`}
              settings={settings}
              accounts={accounts}
              plannedBkuItems={plannedBkuItems}
              initialPlan={selectedPlanForInput}
              selectedYear={selectedYear}
              receiptCounter={receiptCounter}
              setReceiptCounter={setReceiptCounter}
              editingTx={editingTx}
              setEditingTx={setEditingTx}
              onSave={(savedTx, usedPlanId) => {
                setTransactions(prev => {
                  const idx = prev.findIndex(t => t.id === savedTx.id);
                  if (idx >= 0) {
                    const updated = [...prev];
                    updated[idx] = savedTx;
                    return updated;
                  }
                  return [savedTx, ...prev];
                });
                if (usedPlanId) {
                  setPlannedBkuItems(prev => prev.map(p => p.id === usedPlanId ? { ...p, isUsed: true } : p));
                }
                setSelectedPlanForInput(null);
                setPostSaveSuccessTx(savedTx);
              }}
              setActiveTab={setActiveTab}
            />
          )}

          {activeTab === 'data_transaksi' && (
            <TransactionsView
              transactions={transactions.filter(t => t.year === selectedYear)}
              accounts={accounts}
              onEdit={(tx) => {
                setEditingTx(tx);
                setSelectedPlanForInput(null);
                setActiveTab('input_pengeluaran');
              }}
              onDeleteRequest={(tx) => setDeleteConfirmTx(tx)}
              onStatusChange={(id, newStatus) => {
                setTransactions(prev => prev.map(t => t.id === id ? { ...t, status: newStatus } : t));
              }}
              onPrint={(tx, docType = 'kuitansi') => setPrintModalConfig({ tx, initialDocType: docType })}
              onViewProof={(tx) => setViewProofModal(tx)}
              setActiveTab={setActiveTab}
            />
          )}

          {activeTab === 'cetak_kuitansi' && (
            <ReceiptPrintStudio
              transactions={yearTransactions}
              accounts={accounts}
              settings={settings}
              onPrintSingle={(tx, docType = 'kuitansi') => setPrintModalConfig({ tx, initialDocType: docType })}
              setActiveTab={setActiveTab}
            />
          )}

          {activeTab === 'buku_kas' && (
            <DigitalCashBookView
              transactions={yearTransactions}
              inflows={yearInflows}
              settings={settings}
              selectedYear={selectedYear}
              onOpenAddInflow={() => setInflowModalOpen(true)}
            />
          )}

          {activeTab === 'master_rekening' && (
            <AccountMasterView
              accounts={accounts}
              transactions={yearTransactions}
              plannedBkuItems={plannedBkuItems}
              onAddAccount={(newAcc) => setAccounts(prev => [...prev, newAcc])}
              onDeleteAccount={(id) => {
                if (window.confirm(`Hapus kode rekening ini?`)) {
                  setAccounts(prev => prev.filter(a => a.id !== id));
                }
              }}
              onAddPlannedBku={(items) => {
                setPlannedBkuItems(prev => [...items, ...prev]);
              }}
              onDeletePlannedBku={(id) => {
                setPlannedBkuItems(prev => prev.filter(p => p.id !== id));
              }}
              onResetPlannedStatus={(id) => {
                setPlannedBkuItems(prev => prev.map(p => p.id === id ? { ...p, isUsed: false } : p));
              }}
              onCreateReceiptFromPlan={(plan) => {
                setEditingTx(null);
                setSelectedPlanForInput(plan);
                setActiveTab('input_pengeluaran');
              }}
            />
          )}

          {activeTab === 'rekap_anggaran' && (
            <BudgetRecapView
              accounts={accounts}
              transactions={yearTransactions}
              pagu={pagu}
              totalSpent={totalSpent}
            />
          )}

          {activeTab === 'laporan_bos' && (
            <BosReportsView
              transactions={yearTransactions}
              inflows={yearInflows}
              settings={settings}
              selectedYear={selectedYear}
            />
          )}

          {activeTab === 'arsip_dokumen' && (
            <DocumentArchiveView
              transactions={yearTransactions}
              onViewProof={(tx) => setViewProofModal(tx)}
            />
          )}

          {activeTab === 'backup_restore' && (
            <BackupRestoreView
              allState={{ settings, transactions, accounts, plannedBkuItems, inflows, receiptCounter }}
              onRestore={(importedData) => {
                if (importedData.settings) setSettings(importedData.settings);
                if (importedData.transactions) setTransactions(importedData.transactions);
                if (importedData.accounts) setAccounts(importedData.accounts);
                if (importedData.plannedBkuItems) setPlannedBkuItems(importedData.plannedBkuItems);
                if (importedData.inflows) setInflows(importedData.inflows);
                if (importedData.receiptCounter) setReceiptCounter(importedData.receiptCounter);
                alert("Restorasi data database berhasil!");
              }}
              onReset={handleResetData}
            />
          )}

          {activeTab === 'pengaturan' && (
            <SchoolSettingsView
              settings={settings}
              onSave={(updated) => {
                setSettings(updated);
                alert("Pengaturan Sekolah berhasil disimpan!");
              }}
            />
          )}
        </main>
      </div>

      {/* MODALS */}
      {deleteConfirmTx && (
        <DeleteConfirmModal
          tx={deleteConfirmTx}
          onClose={() => setDeleteConfirmTx(null)}
          onConfirmDelete={(id) => {
            setTransactions(prev => prev.filter(t => t.id !== id));
            setDeleteConfirmTx(null);
          }}
          onMarkCancelled={(id) => {
            setTransactions(prev => prev.map(t => t.id === id ? { ...t, status: 'Dibatalkan' } : t));
            setDeleteConfirmTx(null);
          }}
        />
      )}

      {printModalConfig && (
        <OfficialReceiptModal
          tx={printModalConfig.tx}
          initialDocType={printModalConfig.initialDocType || 'kuitansi'}
          settings={settings}
          onClose={() => setPrintModalConfig(null)}
          setActiveTab={setActiveTab}
        />
      )}

      {viewProofModal && (
        <ProofViewerModal
          tx={viewProofModal}
          onClose={() => setViewProofModal(null)}
        />
      )}

      {postSaveSuccessTx && (
        <PostSaveOptionsModal
          tx={postSaveSuccessTx}
          onClose={() => setPostSaveSuccessTx(null)}
          onPrint={(docType = 'kuitansi') => {
            setPrintModalConfig({ tx: postSaveSuccessTx, initialDocType: docType });
            setPostSaveSuccessTx(null);
          }}
          onNew={() => {
            setPostSaveSuccessTx(null);
            setEditingTx(null);
            setSelectedPlanForInput(null);
            setActiveTab('input_pengeluaran');
          }}
          onViewBKU={() => {
            setPostSaveSuccessTx(null);
            setActiveTab('buku_kas');
          }}
          onDashboard={() => {
            setPostSaveSuccessTx(null);
            setActiveTab('dashboard');
          }}
        />
      )}

      {inflowModalOpen && (
        <AddInflowModal
          selectedYear={selectedYear}
          onClose={() => setInflowModalOpen(false)}
          onSave={(newInf) => {
            setInflows(prev => [newInf, ...prev]);
            setInflowModalOpen(false);
          }}
        />
      )}
    </div>
  );
}

// ==========================================
// 1. DASHBOARD VIEW COMPONENT
// ==========================================
function DashboardView({ settings, transactions, plannedBkuItems, pagu, totalSpent, remainingBudget, realizationPct, setActiveTab, setPrintModalTx }) {
  const pendingPlans = plannedBkuItems.filter(p => !p.isUsed);

  return (
    <div className="space-y-6">
      <div className="bg-gradient-to-r from-indigo-900/60 via-slate-900 to-emerald-950/40 border border-indigo-700/40 rounded-2xl p-6 relative overflow-hidden shadow-lg">
        <div className="relative z-10 space-y-2 max-w-2xl">
          <div className="inline-flex items-center space-x-2 bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 px-3 py-1 rounded-full text-xs font-semibold">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Sistem Keuangan BOS Terintegrasi</span>
          </div>
          <h2 className="text-2xl font-black text-white tracking-tight">
            Selamat Datang, {settings.treasurerName}
          </h2>
          <p className="text-xs text-slate-300 leading-relaxed">
            Unggah file <strong>PDF BKU ARKAS</strong> Anda di menu <strong>Master Rekening & Impor BKU</strong>, lalu pilih transaksi yang ingin dibuatkan Kuitansi, Nota Dinas, maupun Tanda Terima Perorangan.
          </p>
          <div className="pt-2 flex flex-wrap gap-3">
            <button
              onClick={() => setActiveTab('master_rekening')}
              className="bg-indigo-600 hover:bg-indigo-500 text-white font-bold px-4 py-2 rounded-xl text-xs flex items-center space-x-2 shadow-md transition"
            >
              <FileUp className="w-4 h-4" />
              <span>Impor PDF BKU / Input BKU ({pendingPlans.length} Antrean)</span>
            </button>
            <button
              onClick={() => setActiveTab('input_pengeluaran')}
              className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-4 py-2 rounded-xl text-xs flex items-center space-x-2 shadow-md shadow-emerald-950/40 transition"
            >
              <PlusCircle className="w-4 h-4" />
              <span>Buat Kuitansi / Tanda Terima</span>
            </button>
          </div>
        </div>
      </div>

      {/* KPI METRICS GRID */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 shadow-sm">
          <div className="flex justify-between items-start">
            <div>
              <span className="text-xs font-semibold text-slate-400">Total Pagu BOS</span>
              <h3 className="text-lg font-black text-white mt-1">{formatRupiah(pagu)}</h3>
            </div>
            <div className="w-9 h-9 rounded-xl bg-indigo-950 text-indigo-400 border border-indigo-800 flex items-center justify-center">
              <Wallet className="w-5 h-5" />
            </div>
          </div>
          <p className="text-[10px] text-slate-500 mt-3 font-medium">T.A. {settings.fiscalYear} &bull; Dana Reguler BOSP</p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 shadow-sm">
          <div className="flex justify-between items-start">
            <div>
              <span className="text-xs font-semibold text-slate-400">Realisasi Pengeluaran</span>
              <h3 className="text-lg font-black text-emerald-400 mt-1">{formatRupiah(totalSpent)}</h3>
            </div>
            <div className="w-9 h-9 rounded-xl bg-emerald-950 text-emerald-400 border border-emerald-800 flex items-center justify-center">
              <ArrowUpRight className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-3 flex items-center space-x-2">
            <div className="flex-1 bg-slate-950 h-2 rounded-full overflow-hidden border border-slate-800">
              <div className="bg-emerald-500 h-full rounded-full" style={{ width: `${Math.min(realizationPct, 100)}%` }}></div>
            </div>
            <span className="text-[10px] font-bold text-emerald-400">{realizationPct}%</span>
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 shadow-sm">
          <div className="flex justify-between items-start">
            <div>
              <span className="text-xs font-semibold text-slate-400">Sisa Pagu Anggaran</span>
              <h3 className="text-lg font-black text-indigo-300 mt-1">{formatRupiah(remainingBudget)}</h3>
            </div>
            <div className="w-9 h-9 rounded-xl bg-indigo-950 text-indigo-400 border border-indigo-800 flex items-center justify-center">
              <BarChart3 className="w-5 h-5" />
            </div>
          </div>
          <p className="text-[10px] text-slate-500 mt-3 font-medium">Tersedia untuk alokasi sisa</p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 shadow-sm">
          <div className="flex justify-between items-start">
            <div>
              <span className="text-xs font-semibold text-slate-400">Antrean Data BKU</span>
              <h3 className="text-lg font-black text-amber-400 mt-1">{pendingPlans.length} Belum Dicatat</h3>
            </div>
            <div className="w-9 h-9 rounded-xl bg-amber-950 text-amber-400 border border-amber-800 flex items-center justify-center">
              <ClipboardList className="w-5 h-5" />
            </div>
          </div>
          <p className="text-[10px] text-slate-500 mt-3 font-medium">Siap dijadikan kuitansi sekali klik</p>
        </div>
      </div>

      {/* RECENT TRANSACTIONS TABLE */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-white flex items-center">
              <FileText className="w-4 h-4 text-indigo-400 mr-2" />
              Transaksi Pengeluaran Terbaru
            </h3>
            <p className="text-[11px] text-slate-400">Kuitansi, Nota Dinas, dan Tanda Terima Perorangan yang sudah dibuat</p>
          </div>
          <button
            onClick={() => setActiveTab('data_transaksi')}
            className="text-xs font-semibold text-indigo-400 hover:text-indigo-300 flex items-center"
          >
            <span>Lihat Semua ({transactions.length})</span>
            <ChevronRight className="w-4 h-4 ml-0.5" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400 font-semibold uppercase tracking-wider text-[10px]">
                <th className="py-2.5 px-3">No. Kuitansi</th>
                <th className="py-2.5 px-3">Tanggal</th>
                <th className="py-2.5 px-3">Uraian Pembayaran</th>
                <th className="py-2.5 px-3">Jenis Penerima</th>
                <th className="py-2.5 px-3 text-right">Nominal (Rp)</th>
                <th className="py-2.5 px-3 text-center">Dokumen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {transactions.slice(0, 6).map(tx => (
                <tr key={tx.id} className="hover:bg-slate-800/40 transition">
                  <td className="py-2.5 px-3 font-mono font-bold text-emerald-400">{tx.receiptNo}</td>
                  <td className="py-2.5 px-3 text-slate-300">{formatDateIndonesian(tx.date)}</td>
                  <td className="py-2.5 px-3 text-slate-200 font-medium">{tx.purpose}</td>
                  <td className="py-2.5 px-3">
                    {tx.recipientType === 'perorangan' ? (
                      <span className="px-2 py-0.5 bg-amber-950 text-amber-300 border border-amber-800 rounded text-[10px] font-bold">
                        👤 Perorangan ({tx.individualRecipients?.length || 1} Org)
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 bg-slate-800 text-slate-300 border border-slate-700 rounded text-[10px] font-semibold">
                        🏪 Toko / Penyedia
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right font-extrabold text-white">{formatRupiah(tx.amount)}</td>
                  <td className="py-2.5 px-3 text-center">
                    <div className="flex justify-center flex-wrap gap-1">
                      <button
                        onClick={() => setPrintModalTx(tx, 'kuitansi')}
                        className="px-2 py-0.5 bg-indigo-950 text-indigo-300 rounded border border-indigo-800 text-[10px] font-bold"
                      >
                        📄 Kuitansi
                      </button>
                      <button
                        onClick={() => setPrintModalTx(tx, 'nota_dinas')}
                        className="px-2 py-0.5 bg-emerald-950 text-emerald-300 rounded border border-emerald-800 text-[10px] font-bold"
                      >
                        📝 Nota Dinas
                      </button>
                      {tx.recipientType === 'perorangan' && (
                        <button
                          onClick={() => setPrintModalTx(tx, 'tanda_terima')}
                          className="px-2 py-0.5 bg-amber-950 text-amber-300 rounded border border-amber-800 text-[10px] font-bold"
                        >
                          ✍️ Tanda Terima
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ==========================================
// 2. INPUT EXPENSE FORM COMPONENT
// ==========================================
function InputExpenseView({
  settings,
  accounts,
  plannedBkuItems,
  initialPlan,
  selectedYear,
  receiptCounter,
  setReceiptCounter,
  editingTx,
  setEditingTx,
  onSave,
  setActiveTab
}) {
  const [selectedPlanId, setSelectedPlanId] = useState(initialPlan ? initialPlan.id : '');

  const [form, setForm] = useState(() => {
    if (editingTx) {
      return {
        taxAmount: 0,
        recipientType: editingTx.recipientType || 'toko',
        individualRecipients: editingTx.individualRecipients || [],
        paymentMethod: "Non Tunai (Transfer / SiPLah)",
        ...editingTx
      };
    }

    const today = new Date().toISOString().split('T')[0];
    const monthStr = (new Date().getMonth() + 1).toString().padStart(2, '0');
    const seqStr = receiptCounter.toString().padStart(4, '0');
    const autoReceiptNo = `KWT/${selectedYear}/${monthStr}/${seqStr}`;

    if (initialPlan) {
      const matchedAcc = accounts.find(a => a.code === initialPlan.accountCode);
      const amt = Number(initialPlan.amount) || 0;
      return {
        id: `TX-${Date.now()}`,
        year: selectedYear,
        receiptNo: autoReceiptNo,
        bkuNo: initialPlan.bkuNo || `BKU-${seqStr}`,
        activityCode: initialPlan.activityCode || '',
        date: initialPlan.date || today,
        accountId: matchedAcc ? matchedAcc.id : '',
        accountCode: initialPlan.accountCode,
        accountName: initialPlan.accountName || (matchedAcc ? matchedAcc.name : ''),
        expenseGroup: matchedAcc ? matchedAcc.group : 'Belanja Barang dan Jasa',
        sourceFund: `Bendahara Dana BOSP ${settings.schoolName}`,
        amount: amt,
        taxAmount: 0,
        terbilangText: angkaToTerbilang(amt),
        purpose: initialPlan.purpose,
        providerName: initialPlan.recipientType === 'perorangan' ? '-' : (initialPlan.recipientName || ''),
        providerAddress: settings.receiptCity,
        notes: "",
        recipientType: initialPlan.recipientType || 'toko',
        recipientName: initialPlan.recipientName || '',
        recipientTitle: initialPlan.recipientTitle || '',
        individualRecipients: initialPlan.individualRecipients && initialPlan.individualRecipients.length > 0
          ? initialPlan.individualRecipients
          : [{ id: `ir-${Date.now()}`, name: initialPlan.recipientName || '', role: initialPlan.recipientTitle || 'Penerima', qtyDesc: '1 Paket / Keg', amount: amt }],
        paymentDate: initialPlan.date || today,
        paymentMethod: "Non Tunai (Transfer / SiPLah)",
        proofFiles: [],
        status: "Final"
      };
    }

    const defaultAcc = accounts[0] || { id: "A06", code: "5.1.02.02.01.0061", name: "[06.07.01] Listrik-", group: "Belanja Operasional" };
    const defaultPurpose = defaultAcc.name.replace(/^\[.*?\]\s*/, '');

    return {
      id: `TX-${Date.now()}`,
      year: selectedYear,
      receiptNo: autoReceiptNo,
      bkuNo: `BKU-${seqStr}`,
      date: today,
      accountId: defaultAcc.id,
      accountCode: defaultAcc.code,
      accountName: defaultAcc.name,
      expenseGroup: defaultAcc.group,
      sourceFund: `Bendahara Dana BOSP ${settings.schoolName}`,
      amount: 0,
      taxAmount: 0,
      terbilangText: "Nol Rupiah",
      purpose: defaultPurpose,
      providerName: "",
      providerAddress: settings.receiptCity,
      notes: "",
      recipientType: "toko",
      recipientName: "",
      recipientTitle: "",
      individualRecipients: [
        { id: `ir-${Date.now()}`, name: "", role: "Penerima", qtyDesc: "1 Keg", amount: 0 }
      ],
      paymentDate: today,
      paymentMethod: "Non Tunai (Transfer / SiPLah)",
      proofFiles: [],
      status: "Final"
    };
  });

  const handleSelectPlannedBku = (planId) => {
    setSelectedPlanId(planId);
    if (!planId) return;
    const plan = plannedBkuItems.find(p => p.id === planId);
    if (!plan) return;

    const matchedAcc = accounts.find(a => a.code === plan.accountCode);
    const amt = Number(plan.amount) || 0;
    const isPerorangan = plan.recipientType === 'perorangan';

    setForm(prev => ({
      ...prev,
      bkuNo: plan.bkuNo || prev.bkuNo,
      activityCode: plan.activityCode || prev.activityCode || '',
      date: plan.date || prev.date,
      paymentDate: plan.date || prev.date,
      accountId: matchedAcc ? matchedAcc.id : prev.accountId,
      accountCode: plan.accountCode,
      accountName: plan.accountName || (matchedAcc ? matchedAcc.name : prev.accountName),
      expenseGroup: matchedAcc ? matchedAcc.group : prev.expenseGroup,
      purpose: plan.purpose,
      amount: amt,
      taxAmount: 0,
      terbilangText: angkaToTerbilang(amt),
      recipientType: isPerorangan ? 'perorangan' : 'toko',
      recipientName: plan.recipientName || prev.recipientName,
      recipientTitle: plan.recipientTitle || prev.recipientTitle,
      providerName: isPerorangan ? '-' : (plan.recipientName || prev.providerName),
      individualRecipients: plan.individualRecipients && plan.individualRecipients.length > 0
        ? plan.individualRecipients
        : [{ id: `ir-${Date.now()}`, name: plan.recipientName || '', role: plan.recipientTitle || 'Penerima', qtyDesc: '1 Keg', amount: amt }]
    }));
  };

  const handleAccountChange = (selectedId) => {
    const acc = accounts.find(a => a.id === selectedId);
    if (acc) {
      setForm(prev => ({
        ...prev,
        accountId: acc.id,
        accountCode: acc.code,
        accountName: acc.name,
        expenseGroup: acc.group,
        purpose: acc.name.replace(/^\[.*?\]\s*/, '')
      }));
    }
  };

  const handleAmountChange = (val) => {
    const num = parseInt(val, 10) || 0;
    const tax = form.taxAmount || 0;
    const netto = num - tax;
    setForm(prev => ({
      ...prev,
      amount: num,
      terbilangText: angkaToTerbilang(netto > 0 ? netto : num)
    }));
  };

  const addIndividualRow = () => {
    setForm(prev => ({
      ...prev,
      individualRecipients: [
        ...(prev.individualRecipients || []),
        { id: `ir-${Date.now()}-${Math.random()}`, name: "", role: "Penerima", qtyDesc: "1 Keg", amount: 0 }
      ]
    }));
  };

  const updateIndividualRow = (id, field, value) => {
    setForm(prev => {
      const updatedList = (prev.individualRecipients || []).map(item =>
        item.id === id ? { ...item, [field]: field === 'amount' ? (parseInt(value, 10) || 0) : value } : item
      );
      const totalIndAmount = updatedList.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
      const firstPerson = updatedList[0]?.name || '';
      const summaryRecipientName = updatedList.length > 1
        ? `${firstPerson} dkk (${updatedList.length} Orang)`
        : firstPerson;

      const finalAmount = totalIndAmount > 0 ? totalIndAmount : prev.amount;
      const netto = finalAmount - (prev.taxAmount || 0);

      return {
        ...prev,
        individualRecipients: updatedList,
        amount: finalAmount,
        terbilangText: angkaToTerbilang(netto > 0 ? netto : finalAmount),
        recipientName: summaryRecipientName || prev.recipientName
      };
    });
  };

  const removeIndividualRow = (id) => {
    setForm(prev => {
      const updatedList = (prev.individualRecipients || []).filter(item => item.id !== id);
      const totalIndAmount = updatedList.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
      const firstPerson = updatedList[0]?.name || '';
      const summaryRecipientName = updatedList.length > 1
        ? `${firstPerson} dkk (${updatedList.length} Orang)`
        : firstPerson;

      return {
        ...prev,
        individualRecipients: updatedList,
        amount: totalIndAmount > 0 ? totalIndAmount : prev.amount,
        terbilangText: angkaToTerbilang(totalIndAmount > 0 ? totalIndAmount : prev.amount),
        recipientName: summaryRecipientName
      };
    });
  };

  const handleFileUpload = (e) => {
    const files = Array.from(e.target.files);
    if (!files.length) return;

    const newFiles = files.map(f => ({
      id: `file-${Date.now()}-${Math.random()}`,
      name: f.name,
      type: f.type,
      size: `${(f.size / 1024).toFixed(0)} KB`,
      url: URL.createObjectURL(f)
    }));

    setForm(prev => ({
      ...prev,
      proofFiles: [...(prev.proofFiles || []), ...newFiles]
    }));
  };

  const handleRemoveFile = (fileId) => {
    setForm(prev => ({
      ...prev,
      proofFiles: (prev.proofFiles || []).filter(f => f.id !== fileId)
    }));
  };

  const handleSubmit = (e) => {
    e.preventDefault();

    if (!form.amount || form.amount <= 0) {
      alert("Nominal pembayaran harus lebih dari 0!");
      return;
    }
    if (!form.recipientName.trim()) {
      alert("Nama penerima wajib diisi!");
      return;
    }
    if (!form.purpose.trim()) {
      alert("Uraian belanja wajib diisi!");
      return;
    }

    onSave(form, selectedPlanId);

    if (!editingTx) {
      setReceiptCounter(prev => prev + 1);
    }
  };

  const availablePlans = plannedBkuItems.filter(p => !p.isUsed || p.id === selectedPlanId);

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex items-center justify-between border-b border-slate-800 pb-4">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center">
            <PlusCircle className="w-5 h-5 text-emerald-400 mr-2" />
            {editingTx ? 'Edit Data Transaksi & Kuitansi' : 'Buat Kuitansi, Nota Dinas & Tanda Terima'}
          </h2>
          <p className="text-xs text-slate-400">Pilih transaksi dari Daftar BKU hasil impor PDF atau ketik manual</p>
        </div>
        {editingTx && (
          <button
            onClick={() => { setEditingTx(null); setActiveTab('data_transaksi'); }}
            className="text-xs text-slate-400 hover:text-white px-3 py-1.5 bg-slate-800 rounded-lg border border-slate-700"
          >
            Batal Edit
          </button>
        )}
      </div>

      {!editingTx && (
        <div className="bg-gradient-to-r from-indigo-950/90 to-slate-900 border border-indigo-600/50 rounded-2xl p-5 space-y-3 shadow-md">
          <div className="flex items-center justify-between">
            <label className="text-xs font-bold text-indigo-300 uppercase tracking-wider flex items-center">
              <ClipboardList className="w-4 h-4 mr-1.5 text-emerald-400" />
              Pilih Transaksi Dari Data BKU (Otomatis Terisi)
            </label>
            <button
              type="button"
              onClick={() => setActiveTab('master_rekening')}
              className="text-[11px] font-semibold text-emerald-400 hover:underline"
            >
              + Impor PDF BKU di Master Rekening
            </button>
          </div>
          <select
            value={selectedPlanId}
            onChange={(e) => handleSelectPlannedBku(e.target.value)}
            className="w-full bg-slate-950 border border-indigo-500/60 rounded-xl px-3.5 py-2.5 text-xs text-white font-semibold focus:outline-none focus:border-emerald-400"
          >
            <option value="">-- Klik untuk memilih transaksi dari daftar BKU Anda ({availablePlans.length} tersedia) --</option>
            {availablePlans.map(plan => (
              <option key={plan.id} value={plan.id}>
                [{formatDateIndonesian(plan.date)}] {plan.activityCode ? `[Keg: ${plan.activityCode}] ` : ''}{plan.bkuNo ? `(${plan.bkuNo}) ` : ''}{plan.accountCode} - {plan.purpose}
              </option>
            ))}
          </select>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* GROUP 1: IDENTITAS TRANSAKSI */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-sm">
          <h3 className="text-xs font-bold text-indigo-400 uppercase tracking-wider flex items-center">
            <Building2 className="w-4 h-4 mr-1.5" /> 1. Identitas Transaksi & Kode Rekening
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs">
            <div>
              <label className="block text-slate-300 font-medium mb-1">Tahun Anggaran</label>
              <input
                type="text"
                value={form.year}
                disabled
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-slate-400 font-semibold"
              />
            </div>

            <div>
              <label className="block text-slate-300 font-medium mb-1">Nomor Kuitansi</label>
              <input
                type="text"
                value={form.receiptNo}
                onChange={(e) => setForm({ ...form, receiptNo: e.target.value })}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 font-mono font-bold text-emerald-400"
                required
              />
            </div>

            <div>
              <label className="block text-slate-300 font-medium mb-1">Nomor Buku (BKU)</label>
              <input
                type="text"
                value={form.bkuNo}
                onChange={(e) => setForm({ ...form, bkuNo: e.target.value })}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 font-mono font-bold text-indigo-300"
              />
            </div>

            <div>
              <label className="block text-slate-300 font-medium mb-1">Tanggal Transaksi</label>
              <input
                type="date"
                value={form.date}
                onChange={(e) => setForm({ ...form, date: e.target.value, paymentDate: e.target.value })}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white font-medium"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs pt-2">
            <div>
              <label className="block text-slate-300 font-medium mb-1">Pilih Barang / Rekening ARKAS</label>
              <select
                value={form.accountId || ""}
                onChange={(e) => handleAccountChange(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-indigo-300 font-mono font-semibold"
              >
                <option value="" disabled>Pilih Barang / Rincian...</option>
                {accounts.map(acc => (
                  <option key={acc.id} value={acc.id}>
                    {acc.code} - {acc.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-slate-300 font-medium mb-1">Kode Rekening Teralokasi</label>
              <input
                type="text"
                value={form.accountCode}
                onChange={(e) => setForm({ ...form, accountCode: e.target.value })}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-slate-300 font-medium font-mono"
              />
            </div>
          </div>
        </div>

        {/* GROUP 2: JENIS PENERIMA (TOKO VS PERORANGAN / TANDA TERIMA) */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-amber-400 uppercase tracking-wider flex items-center">
              <UserCheck className="w-4 h-4 mr-1.5" /> 2. Kategori Penerima & Pembuatan Tanda Terima
            </h3>

            <div className="flex bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs">
              <button
                type="button"
                onClick={() => setForm({ ...form, recipientType: 'toko' })}
                className={`px-3 py-1.5 rounded-lg font-bold transition ${
                  form.recipientType === 'toko' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                🏪 Toko / Penyedia Barang
              </button>
              <button
                type="button"
                onClick={() => setForm({ ...form, recipientType: 'perorangan' })}
                className={`px-3 py-1.5 rounded-lg font-bold transition ${
                  form.recipientType === 'perorangan' ? 'bg-amber-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                👤 Orang / Perorangan (+ Tanda Terima)
              </button>
            </div>
          </div>

          {form.recipientType === 'perorangan' ? (
            <div className="bg-amber-950/20 border border-amber-700/40 rounded-2xl p-4 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-bold text-amber-300 flex items-center">
                    <Users className="w-4 h-4 mr-1.5" /> Daftar Penerima Uang Perorangan (Otomatis Jadi Dokumen Tanda Terima)
                  </h4>
                  <p className="text-[11px] text-slate-400">Masukkan 1 orang atau beberapa penerima sekaligus (misal: Honorarium, Transport Rapat, Narasumber).</p>
                </div>
                <button
                  type="button"
                  onClick={addIndividualRow}
                  className="bg-amber-600 hover:bg-amber-500 text-white font-bold px-3 py-1.5 rounded-xl text-xs flex items-center space-x-1"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>+ Tambah Orang</span>
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-amber-800/40 text-amber-200/80 text-[10px] uppercase">
                      <th className="py-2 px-2 w-8">No</th>
                      <th className="py-2 px-2">Nama Lengkap Penerima</th>
                      <th className="py-2 px-2">Jabatan / Peran</th>
                      <th className="py-2 px-2">Volume / Ket.</th>
                      <th className="py-2 px-2 text-right">Nominal Diterima (Rp)</th>
                      <th className="py-2 px-2 w-8"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-amber-900/30">
                    {(form.individualRecipients || []).map((person, index) => (
                      <tr key={person.id}>
                        <td className="py-2 px-2 text-slate-400 font-mono">{index + 1}</td>
                        <td className="py-2 px-2">
                          <input
                            type="text"
                            placeholder="Nama lengkap & gelar..."
                            value={person.name}
                            onChange={(e) => updateIndividualRow(person.id, 'name', e.target.value)}
                            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white font-semibold"
                            required
                          />
                        </td>
                        <td className="py-2 px-2">
                          <input
                            type="text"
                            placeholder="Guru / Pelatih / Operator"
                            value={person.role}
                            onChange={(e) => updateIndividualRow(person.id, 'role', e.target.value)}
                            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-200"
                          />
                        </td>
                        <td className="py-2 px-2">
                          <input
                            type="text"
                            placeholder="1 Bulan / 2 Kali"
                            value={person.qtyDesc}
                            onChange={(e) => updateIndividualRow(person.id, 'qtyDesc', e.target.value)}
                            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-300"
                          />
                        </td>
                        <td className="py-2 px-2">
                          <input
                            type="number"
                            value={person.amount}
                            onChange={(e) => updateIndividualRow(person.id, 'amount', e.target.value)}
                            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-right text-emerald-400 font-bold"
                            required
                          />
                        </td>
                        <td className="py-2 px-2 text-center">
                          {(form.individualRecipients || []).length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeIndividualRow(person.id)}
                              className="text-rose-400 hover:text-rose-300 p-1"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs pt-2 border-t border-amber-800/30">
                <div>
                  <label className="block text-slate-300 font-medium mb-1">Nama Tercantum di Kuitansi Utama</label>
                  <input
                    type="text"
                    value={form.recipientName}
                    onChange={(e) => setForm({ ...form, recipientName: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white font-semibold"
                    required
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-medium mb-1">Keterangan Jabatan di Kuitansi</label>
                  <input
                    type="text"
                    value={form.recipientTitle}
                    onChange={(e) => setForm({ ...form, recipientTitle: e.target.value })}
                    placeholder="Contoh: Penerima Honorarium / Peserta Kegiatan"
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white"
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block text-slate-300 font-medium mb-1">Nama Penerima Uang (Pemilik Toko / Direktur)</label>
                <input
                  type="text"
                  value={form.recipientName}
                  onChange={(e) => setForm({ ...form, recipientName: e.target.value })}
                  placeholder="Hj. Erlina"
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white font-semibold"
                  required
                />
              </div>

              <div>
                <label className="block text-slate-300 font-medium mb-1">Jabatan / Nama Toko</label>
                <input
                  type="text"
                  value={form.recipientTitle}
                  onChange={(e) => setForm({ ...form, recipientTitle: e.target.value })}
                  placeholder="Direktur CV Murakata Jaya"
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white"
                />
              </div>
            </div>
          )}
        </div>

        {/* GROUP 3: RINCIAN PEMBAYARAN */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-sm">
          <h3 className="text-xs font-bold text-emerald-400 uppercase tracking-wider flex items-center">
            <Wallet className="w-4 h-4 mr-1.5" /> 3. Rincian Nominal & Uraian Belanja
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div>
              <label className="block text-slate-300 font-medium mb-1">Sudah Terima Dari</label>
              <input
                type="text"
                value={form.sourceFund}
                onChange={(e) => setForm({ ...form, sourceFund: e.target.value })}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white"
                required
              />
            </div>

            <div>
              <label className="block text-slate-300 font-medium mb-1">Jumlah Bruto (Rp)</label>
              <input
                type="number"
                value={form.amount}
                onChange={(e) => handleAmountChange(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-emerald-400 font-extrabold text-sm"
                required
              />
            </div>

            <div>
              <label className="block text-slate-300 font-medium mb-1">Pajak (Rp)</label>
              <input
                type="number"
                value={form.taxAmount || 0}
                onChange={(e) => {
                  const tax = parseInt(e.target.value, 10) || 0;
                  const netto = form.amount - tax;
                  setForm({
                    ...form,
                    taxAmount: tax,
                    terbilangText: angkaToTerbilang(netto > 0 ? netto : form.amount)
                  });
                }}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-amber-400 font-bold text-sm"
              />
            </div>
          </div>

          <div className="text-xs">
            <label className="block text-slate-400 font-medium mb-1">Terbilang (Otomatis Netto Bahasa Indonesia)</label>
            <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 text-slate-300 font-serif italic text-xs">
              "{form.terbilangText}"
            </div>
          </div>

          <div className="text-xs">
            <label className="block text-slate-300 font-medium mb-1">Buat Pembayaran / Uraian Belanja</label>
            <textarea
              rows={2}
              value={form.purpose}
              onChange={(e) => setForm({ ...form, purpose: e.target.value })}
              placeholder="Contoh: Honorarium Operator Sekolah Bulan Juli 2026"
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-indigo-500"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block text-slate-300 font-medium mb-1">Metode Pembayaran</label>
              <input
                type="text"
                value="Non Tunai (Transfer / CMS / SiPLah)"
                disabled
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-emerald-400 font-bold"
              />
            </div>

            <div>
              <label className="block text-slate-300 font-medium mb-1">Status Transaksi</label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white font-bold"
              >
                <option value="Final">Final (Masuk Laporan & BKU)</option>
                <option value="Draft">Draft (Sementara)</option>
              </select>
            </div>
          </div>
        </div>

        {/* GROUP 4: UPLOAD BUKTI */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-sm">
          <h3 className="text-xs font-bold text-indigo-400 uppercase tracking-wider flex items-center">
            <Upload className="w-4 h-4 mr-1.5" /> 4. Upload Berkas Bukti (Struk Transfer / Nota)
          </h3>

          <div className="border-2 border-dashed border-slate-800 hover:border-indigo-600/60 rounded-2xl p-5 text-center transition cursor-pointer bg-slate-950/50">
            <input
              type="file"
              multiple
              accept="image/*,.pdf"
              onChange={handleFileUpload}
              className="hidden"
              id="file-upload-input"
            />
            <label htmlFor="file-upload-input" className="cursor-pointer space-y-1.5 block">
              <Upload className="w-7 h-7 text-indigo-400 mx-auto" />
              <p className="text-xs font-semibold text-slate-200">Klik untuk unggah struk transfer bank atau bukti pendukung</p>
            </label>
          </div>

          {form.proofFiles && form.proofFiles.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2">
              {form.proofFiles.map(file => (
                <div key={file.id} className="flex items-center justify-between bg-slate-950 border border-slate-800 p-2.5 rounded-xl text-xs">
                  <span className="text-slate-200 truncate">{file.name}</span>
                  <button type="button" onClick={() => handleRemoveFile(file.id)} className="text-rose-400 p-1">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* SUBMIT */}
        <div className="flex items-center justify-end space-x-3 pt-2">
          <button
            type="button"
            onClick={() => setActiveTab('dashboard')}
            className="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-xs"
          >
            Batal
          </button>
          <button
            type="submit"
            className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-500 hover:to-emerald-400 text-white font-bold text-xs shadow-lg shadow-emerald-950/50 flex items-center space-x-2"
          >
            <Check className="w-4 h-4" />
            <span>
              {form.recipientType === 'perorangan'
                ? 'Simpan & Generate Kuitansi + Nota Dinas + Tanda Terima'
                : 'Simpan & Generate Kuitansi + Nota Dinas'}
            </span>
          </button>
        </div>
      </form>
    </div>
  );
}

// ==========================================
// TRANSACTIONS VIEW COMPONENT
// ==========================================
function TransactionsView({ transactions, accounts, onEdit, onDeleteRequest, onStatusChange, onPrint, setActiveTab }) {
  const [searchTerm, setSearchTerm] = useState('');
  const [filterAccount, setFilterAccount] = useState('ALL');
  const [filterStatus, setFilterStatus] = useState('ALL');

  const filtered = useMemo(() => {
    return transactions.filter(t => {
      const matchSearch =
        !searchTerm ||
        (t.receiptNo && t.receiptNo.toLowerCase().includes(searchTerm.toLowerCase())) ||
        (t.purpose && t.purpose.toLowerCase().includes(searchTerm.toLowerCase())) ||
        (t.recipientName && t.recipientName.toLowerCase().includes(searchTerm.toLowerCase()));
      const matchAcc = filterAccount === 'ALL' || t.accountCode === filterAccount;
      const matchStatus = filterStatus === 'ALL' || t.status === filterStatus;
      return matchSearch && matchAcc && matchStatus;
    });
  }, [transactions, searchTerm, filterAccount, filterStatus]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center">
            <FileText className="w-5 h-5 text-indigo-400 mr-2" />
            Data Transaksi Pengeluaran BOS
          </h2>
          <p className="text-xs text-slate-400">Daftar seluruh kuitansi, nota dinas, dan tanda terima yang sudah dibuat</p>
        </div>
        <button
          onClick={() => setActiveTab('input_pengeluaran')}
          className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-4 py-2 rounded-xl text-xs flex items-center space-x-1.5 shadow-md shadow-emerald-950/40"
        >
          <PlusCircle className="w-4 h-4" />
          <span>+ Buat Kuitansi Baru</span>
        </button>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
        <div>
          <label className="block text-slate-400 mb-1 font-medium">Cari Transaksi</label>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="No Kuitansi / Uraian / Penerima..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-3 py-2 text-white"
            />
          </div>
        </div>

        <div>
          <label className="block text-slate-400 mb-1 font-medium">Filter Kode Rekening</label>
          <select
            value={filterAccount}
            onChange={(e) => setFilterAccount(e.target.value)}
            className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-slate-300"
          >
            <option value="ALL">Semua Rekening</option>
            {accounts.map(acc => (
              <option key={acc.id} value={acc.code}>{acc.code} - {acc.name}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-slate-400 mb-1 font-medium">Filter Status</label>
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-slate-300"
          >
            <option value="ALL">Semua Status</option>
            <option value="Final">Final</option>
            <option value="Draft">Draft</option>
            <option value="Dibatalkan">Dibatalkan</option>
          </select>
        </div>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-950 border-b border-slate-800 text-slate-400 uppercase tracking-wider text-[10px]">
                <th className="py-3 px-3">No. Kuitansi</th>
                <th className="py-3 px-3">Tanggal</th>
                <th className="py-3 px-3">Uraian Belanja</th>
                <th className="py-3 px-3">Penerima</th>
                <th className="py-3 px-3 text-right">Nominal (Rp)</th>
                <th className="py-3 px-3 text-center">Status</th>
                <th className="py-3 px-3 text-center">Cetak & Dokumen</th>
                <th className="py-3 px-3 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center py-8 text-slate-500">
                    Tidak ditemukan data transaksi yang sesuai filter.
                  </td>
                </tr>
              ) : (
                filtered.map(tx => (
                  <tr key={tx.id} className="hover:bg-slate-800/40 transition">
                    <td className="py-3 px-3 font-mono font-bold text-emerald-400">{tx.receiptNo}</td>
                    <td className="py-3 px-3 text-slate-300">{formatDateIndonesian(tx.date)}</td>
                    <td className="py-3 px-3 text-slate-200 font-medium">{tx.purpose}</td>
                    <td className="py-3 px-3 text-slate-300">
                      <div>{tx.recipientName}</div>
                      {tx.recipientType === 'perorangan' && (
                        <span className="text-[10px] text-amber-400 font-semibold">👤 Perorangan</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-extrabold text-white">{formatRupiah(tx.amount)}</td>
                    <td className="py-3 px-3 text-center">
                      <select
                        value={tx.status}
                        onChange={(e) => onStatusChange(tx.id, e.target.value)}
                        className={`text-[10px] font-bold rounded px-1.5 py-0.5 border cursor-pointer ${
                          tx.status === 'Final'
                            ? 'bg-emerald-950 text-emerald-400 border-emerald-800'
                            : tx.status === 'Draft'
                            ? 'bg-amber-950 text-amber-400 border-amber-800'
                            : 'bg-rose-950 text-rose-400 border-rose-800'
                        }`}
                      >
                        <option value="Final">Final</option>
                        <option value="Draft">Draft</option>
                        <option value="Dibatalkan">Dibatalkan</option>
                      </select>
                    </td>
                    <td className="py-3 px-3 text-center">
                      <div className="flex justify-center flex-wrap gap-1">
                        <button
                          onClick={() => onPrint(tx, 'kuitansi')}
                          className="px-2 py-0.5 bg-indigo-950 hover:bg-indigo-900 text-indigo-300 rounded border border-indigo-800 text-[10px] font-bold"
                        >
                          📄 Kuitansi
                        </button>
                        <button
                          onClick={() => onPrint(tx, 'nota_dinas')}
                          className="px-2 py-0.5 bg-emerald-950 hover:bg-emerald-900 text-emerald-300 rounded border border-emerald-800 text-[10px] font-bold"
                        >
                          📝 Nota Dinas
                        </button>
                        {tx.recipientType === 'perorangan' && (
                          <button
                            onClick={() => onPrint(tx, 'tanda_terima')}
                            className="px-2 py-0.5 bg-amber-950 hover:bg-amber-900 text-amber-300 rounded border border-amber-800 text-[10px] font-bold"
                          >
                            ✍️ Tanda Terima
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-center">
                      <div className="flex justify-center space-x-1">
                        <button
                          onClick={() => onEdit(tx)}
                          className="p-1 text-slate-400 hover:text-white hover:bg-slate-800 rounded"
                          title="Edit Transaksi"
                        >
                          <Edit className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => onDeleteRequest(tx)}
                          className="p-1 text-rose-400 hover:text-rose-300 hover:bg-rose-950/50 rounded"
                          title="Hapus Transaksi"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ==========================================
// DOKUMEN TANDA TERIMA PERORANGAN CARD
// ==========================================
function TandaTerimaCard({ tx, settings }) {
  const items = (tx.individualRecipients && tx.individualRecipients.length > 0)
    ? tx.individualRecipients
    : [{ id: '1', name: tx.recipientName || '-', role: tx.recipientTitle || 'Penerima', qtyDesc: '1 Paket / Keg', amount: Number(tx.amount) || 0 }];

  const totalAmount = items.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);

  return (
    <div className="bg-white text-black p-8 max-w-2xl mx-auto font-sans border border-slate-300 rounded-none shadow-md text-xs leading-relaxed printable-area">
      <div className="text-center border-b-2 border-black pb-3 mb-4">
        <h2 className="text-base font-extrabold uppercase tracking-wide">DAFTAR TANDA TERIMA PEMBAYARAN / UANG</h2>
        <h3 className="text-sm font-bold uppercase">{settings.schoolName || 'SD NEGERI 1 SUNGAI BULUH'}</h3>
        <p className="text-[11px] mt-0.5">
          Tahun Anggaran : <span className="font-bold">{tx.year || settings.fiscalYear}</span> &nbsp;|&nbsp; Kode Rekening : <span className="font-mono font-bold">{tx.accountCode}</span>
        </p>
      </div>

      <div className="space-y-1 text-xs mb-4">
        <div className="grid grid-cols-5">
          <span className="font-semibold">Keperluan / Uraian</span>
          <span className="col-span-4 font-bold">: {tx.purpose}</span>
        </div>
        <div className="grid grid-cols-5">
          <span className="font-semibold">No. Kuitansi / BKU</span>
          <span className="col-span-4 font-mono">: {tx.receiptNo} ({tx.bkuNo || 'BKU'})</span>
        </div>
        <div className="grid grid-cols-5">
          <span className="font-semibold">Tanggal Pembayaran</span>
          <span className="col-span-4">: {formatDateIndonesian(tx.date)} (Non Tunai / Transfer)</span>
        </div>
      </div>

      <table className="w-full border-collapse border border-black text-[11px] mb-6">
        <thead>
          <tr className="bg-slate-100 font-bold text-center">
            <th className="border border-black p-2 w-10">No</th>
            <th className="border border-black p-2">Nama Penerima</th>
            <th className="border border-black p-2">Jabatan / Keterangan</th>
            <th className="border border-black p-2 text-right">Jumlah Diterima</th>
            <th className="border border-black p-2 w-36">Tanda Tangan</th>
          </tr>
        </thead>
        <tbody>
          {items.map((p, idx) => (
            <tr key={p.id || idx}>
              <td className="border border-black p-2.5 text-center font-mono">{idx + 1}</td>
              <td className="border border-black p-2.5 font-bold">{p.name || '-'}</td>
              <td className="border border-black p-2.5">
                {p.role || '-'} {p.qtyDesc ? <span className="text-[10px] text-slate-600">({p.qtyDesc})</span> : ''}
              </td>
              <td className="border border-black p-2.5 text-right font-mono font-bold">{formatRupiah(p.amount)}</td>
              <td className="border border-black p-2.5 font-mono text-[10px] text-slate-600">
                <div className={idx % 2 === 0 ? 'text-left' : 'text-right pt-2'}>
                  {idx + 1}. ......................
                </div>
              </td>
            </tr>
          ))}
          <tr className="font-bold bg-slate-50">
            <td colSpan={3} className="border border-black p-2 text-center">TOTAL JUMLAH DITERIMA</td>
            <td className="border border-black p-2 text-right font-mono">{formatRupiah(totalAmount)}</td>
            <td className="border border-black p-2"></td>
          </tr>
        </tbody>
      </table>

      <div className="grid grid-cols-2 gap-8 pt-4 text-xs text-center">
        <div>
          <p className="font-semibold">Mengetahui,</p>
          <p className="font-bold">Kepala Sekolah</p>
          <div className="h-16"></div>
          <p className="font-bold underline">{settings.principalName}</p>
          <p className="text-[10px]">NIP. {settings.principalNip}</p>
        </div>

        <div>
          <p>{settings.receiptCity || 'Barabai'}, {formatDateIndonesian(tx.date)}</p>
          <p className="font-bold">Bendahara BOSP,</p>
          <div className="h-16"></div>
          <p className="font-bold underline">{settings.treasurerName}</p>
          <p className="text-[10px]">NIP. {settings.treasurerNip}</p>
        </div>
      </div>
    </div>
  );
}

// ==========================================
// NOTA DINAS OFFICIAL CARD COMPONENT
// ==========================================
function NotaDinasCard({ tx, settings }) {
  const [imgError, setImgError] = useState(false);
  const bruto = Number(tx.amount) || 0;
  const tax = Number(tx.taxAmount) || 0;
  const netto = bruto - tax;
  const terbilangNetto = tx.terbilangText || angkaToTerbilang(netto > 0 ? netto : bruto);

  return (
    <div className="bg-white text-black p-8 max-w-2xl mx-auto font-serif border border-slate-300 rounded-none shadow-md text-xs leading-relaxed printable-area">
      <div className="border-b-4 border-double border-black pb-3 mb-4 text-center">
        <div className="flex items-center justify-between mb-2">
          <div className="w-20 h-24 shrink-0 flex items-center justify-center">
            {!imgError ? (
              <img 
                src={settings.kopSuratLogoUrl || "https://tse2.mm.bing.net/th/id/OIP.8Tgt0pqtLdmhQ6pGtTkiIAHaE8?r=0&pid=Api&h=220&P=0"} 
                alt="" 
                crossOrigin="anonymous"
                className="w-20 h-[75px] object-contain drop-shadow-sm"
                onError={() => setImgError(true)}
              />
            ) : (
              <svg viewBox="0 0 120 140" className="w-16 h-[85px]" xmlns="http://www.w3.org/2000/svg">
                <path d="M 10,15 Q 60,0 110,15 L 105,85 Q 100,120 60,135 Q 20,120 15,85 Z" fill="#FACC15" stroke="#000000" strokeWidth="4"/>
                <path d="M 12,17 Q 60,3 108,17 L 107,36 L 13,36 Z" fill="#FFFFFF" stroke="#000000" strokeWidth="2"/>
                <text x="60" y="30" fontSize="14" fontWeight="900" textAnchor="middle" fill="#000000" fontFamily="sans-serif">BARABAI</text>
                <rect x="53" y="37" width="14" height="72" fill="#9A3412" />
                <polygon points="60,124 42,105 78,105" fill="#9A3412" />
                <path d="M 30,96 L 90,96 L 86,109 L 34,109 Z" fill="#FFFFFF" stroke="#000000" strokeWidth="2" />
                <text x="60" y="106" fontSize="9.5" fontWeight="800" textAnchor="middle" fill="#000000" fontFamily="sans-serif">murakata</text>
              </svg>
            )}
          </div>
          <div className="flex-1 text-center font-sans px-2">
            <h3 className="font-extrabold text-sm uppercase leading-tight">PEMERINTAH KABUPATEN HULU SUNGAI TENGAH</h3>
            <h3 className="font-extrabold text-sm uppercase leading-tight">DINAS PENDIDIKAN</h3>
            <h2 className="font-black text-base uppercase leading-tight text-black">{settings.schoolName || 'SD NEGERI 1 SUNGAI BULUH'}</h2>
            <p className="text-[10px] font-semibold mt-0.5">NSS: 101150606021 NIS: 10606021 NPSN: 30302409</p>
            <p className="text-[10px] font-normal">Jl. Ambawang Jurusan Amuntai Desa Sungai Buluh RT 03 RW 02 Kec. Labuan Amas Utara</p>
          </div>
          <div className="w-20 h-24 shrink-0"></div>
        </div>
      </div>

      {/* Tambahan Judul NOTA DINAS di bawah KOP Surat */}
      <div className="text-center mb-4">
        <h2 className="text-base font-extrabold font-sans tracking-widest uppercase border-b-2 border-black inline-block px-4 pb-0.5">
          NOTA DINAS
        </h2>
      </div>

      <div className="font-sans text-xs space-y-1 border-b border-black pb-3 mb-4">
        <div className="grid grid-cols-6">
          <span className="font-bold">Kepada</span>
          <span className="col-span-5">: Kepala Sekolah / Penanggung Jawab BOSP {settings.schoolName}</span>
        </div>
        <div className="grid grid-cols-6">
          <span className="font-bold">Dari</span>
          <span className="col-span-5">: Bendahara BOSP</span>
        </div>
        <div className="grid grid-cols-6">
          <span className="font-bold">Tanggal</span>
          <span className="col-span-5">: {formatDateIndonesian(tx.date)}</span>
        </div>
        <div className="grid grid-cols-6">
          <span className="font-bold">Hal</span>
          <span className="col-span-5 font-semibold">: Mohon persetujuan pembayaran</span>
        </div>
      </div>

      <div className="font-sans text-xs space-y-4 my-4">
        <p className="leading-relaxed">
          Mohon pembayaran sebesar <span className="font-bold italic">{terbilangNetto}</span> yang dibebankan pada:
        </p>

        <table className="w-full border-collapse border border-black text-center text-[11px]">
          <thead>
            <tr className="bg-slate-100 font-bold">
              <th className="border border-black p-2 w-2/5">Kode Rekening</th>
              <th className="border border-black p-2">Tanggal</th>
              <th className="border border-black p-2">Jumlah Bruto (Rp)</th>
              <th className="border border-black p-2">Pajak</th>
              <th className="border border-black p-2">Jumlah Netto (Rp)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="border border-black p-2 text-left font-mono font-semibold">
                {tx.accountCode} {tx.accountName}
              </td>
              <td className="border border-black p-2">{formatDateIndonesian(tx.date)}</td>
              <td className="border border-black p-2 text-right font-mono">{formatRupiah(bruto)}</td>
              <td className="border border-black p-2 text-right font-mono">{tax > 0 ? formatRupiah(tax) : 'Rp 0'}</td>
              <td className="border border-black p-2 text-right font-mono font-bold">{formatRupiah(netto)}</td>
            </tr>
            <tr className="font-bold bg-slate-50">
              <td colSpan={2} className="border border-black p-2 text-center">Total</td>
              <td className="border border-black p-2 text-right font-mono">{formatRupiah(bruto)}</td>
              <td className="border border-black p-2 text-right font-mono">{tax > 0 ? formatRupiah(tax) : 'Rp 0'}</td>
              <td className="border border-black p-2 text-right font-mono">{formatRupiah(netto)}</td>
            </tr>
          </tbody>
        </table>

        <div className="space-y-1 text-xs pt-2">
          <p>Untuk Biaya tersebut dibebankan atas :</p>
          <p>Kode/Nama Program : <span className="font-semibold">Dana BOSP Reguler</span></p>
          <p className="pt-2">yang saldonya masih cukup tersedia.</p>
          <p>Demikian disampaikan selanjutnya, mohon pertimbangan Bapak/Ibu.</p>
        </div>
      </div>

      <div className="pt-8 font-sans text-xs">
        <div className="flex justify-end mb-12">
          <div className="text-center w-64">
            <p className="font-semibold">Pemohon</p>
            <p className="font-bold">Bendahara BOSP</p>
            <div className="h-16"></div>
            <p className="font-bold underline">{settings.treasurerName}</p>
            <p className="text-[10px] font-mono">NIP. {settings.treasurerNip}</p>
          </div>
        </div>

        <div className="border-t border-black pt-2">
          <p className="font-bold italic">Disposisi atasan / Penanggungjawab :</p>
        </div>
      </div>
    </div>
  );
}

// ==========================================
// FORMAL OFFICIAL BOSP RECEIPT CARD
// ==========================================
function OfficialReceiptCard({ tx, settings }) {
  return (
    <div className="bg-white text-black p-8 max-w-2xl mx-auto font-serif border border-slate-300 rounded-none shadow-md text-xs leading-relaxed printable-area">
      <div className="border-b-2 border-black pb-3 mb-4">
        <div className="grid grid-cols-2 gap-2 text-[11px] font-sans font-semibold">
          <div>
            <p>Tahun Anggaran : <span className="font-bold">{tx.year || settings.fiscalYear}</span></p>
            <p>Kode / Nama Program : <span className="font-mono">Dana BOSP Reguler</span></p>
            <p>Kode Rekening : <span className="font-mono font-bold">{tx.accountCode}</span></p>
          </div>
          <div className="text-right">
            <p>Nomor Kuitansi : <span className="font-mono font-bold text-black">{tx.receiptNo}</span></p>
            <p>Nomor Buku : <span className="font-mono">{tx.bkuNo || 'BKU-001'}</span></p>
            <p>Metode : <span className="font-bold text-emerald-700">Non Tunai</span></p>
          </div>
        </div>
      </div>

      <div className="text-center my-4">
        <h2 className="text-xl font-bold font-sans tracking-widest uppercase border-b-2 border-black inline-block px-4 pb-0.5">
          KUITANSI
        </h2>
      </div>

      <div className="space-y-3 font-sans my-6 text-xs">
        <div className="grid grid-cols-4">
          <span className="font-semibold text-slate-700">Sudah terima dari</span>
          <span className="col-span-3 font-bold">: {tx.sourceFund || `Bendahara Dana BOSP ${settings.schoolName}`}</span>
        </div>

        <div className="grid grid-cols-4">
          <span className="font-semibold text-slate-700">Jumlah Uang</span>
          <span className="col-span-3 font-extrabold text-sm">: {formatRupiah(tx.amount)}</span>
        </div>

        <div className="grid grid-cols-4">
          <span className="font-semibold text-slate-700">Terbilang</span>
          <span className="col-span-3 italic bg-slate-100 p-2 rounded border border-slate-300 font-serif font-medium">
            ({tx.terbilangText || angkaToTerbilang(tx.amount)})
          </span>
        </div>

        <div className="grid grid-cols-4">
          <span className="font-semibold text-slate-700">Buat Pembayaran</span>
          <span className="col-span-3 font-medium">: {tx.purpose}</span>
        </div>
      </div>

      <div className="pt-6 font-sans text-xs">
        <div className="flex justify-end mb-6">
          <div className="text-center w-64">
            <p>{settings.receiptCity || 'Barabai'}, {formatDateIndonesian(tx.date)}</p>
            <p className="font-semibold mt-1">Yang Menerimakan,</p>
            <div className="h-16"></div>
            <p className="font-bold underline">{tx.recipientName}</p>
            <p className="text-[10px] text-slate-600">{tx.recipientTitle || 'Penerima Pembayaran'}</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-8 pt-4 border-t border-slate-300">
          <div className="text-center">
            <p className="font-semibold">Mengetahui,</p>
            <p className="font-bold">Penanggung Jawab / Kepala Sekolah</p>
            <div className="h-16"></div>
            <p className="font-bold underline">{settings.principalName}</p>
            <p className="text-[10px]">NIP. {settings.principalNip}</p>
          </div>

          <div className="text-center">
            <p>Setuju dan lunas dibayar Non Tunai tanggal: {formatDateIndonesian(tx.paymentDate || tx.date)}</p>
            <p className="font-bold">Bendahara BOSP {settings.schoolName},</p>
            <div className="h-16"></div>
            <p className="font-bold underline">{settings.treasurerName}</p>
            <p className="text-[10px]">NIP. {settings.treasurerNip}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

// ==========================================
// BUKU KAS DIGITAL (BKU) VIEW
// ==========================================
function DigitalCashBookView({ transactions, inflows, settings, selectedYear, onOpenAddInflow }) {
  const [filterMonth, setFilterMonth] = useState('ALL');

  const combinedEntries = useMemo(() => {
    const list = [];

    inflows.forEach(inf => {
      list.push({
        id: inf.id,
        date: inf.date,
        proofNo: inf.proofNo,
        accountCode: 'BENDAHARA/BOS',
        description: inf.description,
        debit: Number(inf.amount) || 0,
        kredit: 0,
        type: 'INFLOW'
      });
    });

    transactions.forEach(tx => {
      if (tx.status !== 'Dibatalkan') {
        list.push({
          id: tx.id,
          date: tx.date,
          proofNo: tx.receiptNo,
          accountCode: tx.accountCode,
          description: tx.purpose,
          debit: 0,
          kredit: Number(tx.amount) || 0,
          type: 'OUTFLOW'
        });
      }
    });

    list.sort((a, b) => new Date(a.date) - new Date(b.date));

    let runningSaldo = 0;
    return list.map(item => {
      runningSaldo = runningSaldo + item.debit - item.kredit;
      return { ...item, saldo: runningSaldo };
    });
  }, [inflows, transactions]);

  const filteredEntries = useMemo(() => {
    if (filterMonth === 'ALL') return combinedEntries;
    const m = parseInt(filterMonth, 10);
    return combinedEntries.filter(item => item.date && new Date(item.date).getMonth() === m);
  }, [combinedEntries, filterMonth]);

  const totalDebit = combinedEntries.reduce((acc, c) => acc + c.debit, 0);
  const totalKredit = combinedEntries.reduce((acc, c) => acc + c.kredit, 0);
  const endingBalance = totalDebit - totalKredit;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center">
            <BookOpen className="w-5 h-5 text-indigo-400 mr-2" />
            Buku Kas Umum (BKU) Digital - Transaksi Non-Tunai
          </h2>
          <p className="text-xs text-slate-400">Pencatatan mutasi rekening bank BOS secara otomatis & kronologis</p>
        </div>
        <div className="flex space-x-2">
          <button
            onClick={onOpenAddInflow}
            className="bg-indigo-600 hover:bg-indigo-500 text-white font-bold px-3.5 py-2 rounded-xl text-xs flex items-center space-x-1.5 shadow-md shadow-indigo-950/40"
          >
            <PlusCircle className="w-4 h-4" />
            <span>+ Catat Penerimaan BOS</span>
          </button>
          <button
            onClick={() => triggerNativePrintWindow('bku-print-area', 'Buku Kas Umum BOS')}
            className="bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-semibold px-3 py-2 rounded-xl text-xs flex items-center space-x-1.5"
          >
            <Printer className="w-4 h-4" />
            <span>Cetak BKU</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-slate-900 border border-slate-800 p-4 rounded-2xl">
          <span className="text-xs font-semibold text-slate-400">Total Transfer Masuk (Debit)</span>
          <h3 className="text-lg font-black text-indigo-400 mt-1">{formatRupiah(totalDebit)}</h3>
        </div>
        <div className="bg-slate-900 border border-slate-800 p-4 rounded-2xl">
          <span className="text-xs font-semibold text-slate-400">Total Belanja Non-Tunai (Kredit)</span>
          <h3 className="text-lg font-black text-rose-400 mt-1">{formatRupiah(totalKredit)}</h3>
        </div>
        <div className="bg-slate-900 border border-slate-800 p-4 rounded-2xl">
          <span className="text-xs font-semibold text-slate-400">Saldo Rekening Bank BOS</span>
          <h3 className="text-lg font-black text-emerald-400 mt-1">{formatRupiah(endingBalance)}</h3>
        </div>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex items-center justify-between text-xs">
        <div className="flex items-center space-x-2">
          <Filter className="w-4 h-4 text-slate-400" />
          <span className="text-slate-300 font-medium">Filter Bulan BKU:</span>
          <select
            value={filterMonth}
            onChange={(e) => setFilterMonth(e.target.value)}
            className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-white font-semibold"
          >
            <option value="ALL">Semua Bulan (Januari - Desember)</option>
            <option value="0">Januari</option>
            <option value="1">Februari</option>
            <option value="2">Maret</option>
            <option value="3">April</option>
            <option value="4">Mei</option>
            <option value="5">Juni</option>
            <option value="6">Juli</option>
            <option value="7">Agustus</option>
            <option value="8">September</option>
            <option value="9">Oktober</option>
            <option value="10">November</option>
            <option value="11">Desember</option>
          </select>
        </div>
        <span className="text-slate-400 text-[11px]">Menampilkan {filteredEntries.length} Baris Mutasi</span>
      </div>

      <div id="bku-print-area" className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-950 border-b border-slate-800 text-slate-400 uppercase tracking-wider text-[10px]">
                <th className="py-3 px-3">Tanggal</th>
                <th className="py-3 px-3">No. Bukti</th>
                <th className="py-3 px-3">Kode Rekening</th>
                <th className="py-3 px-3">Uraian Transaksi</th>
                <th className="py-3 px-3 text-right">Penerimaan / Debit (Rp)</th>
                <th className="py-3 px-3 text-right">Pengeluaran / Kredit (Rp)</th>
                <th className="py-3 px-3 text-right">Saldo Bank (Rp)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 font-mono">
              {filteredEntries.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center py-8 text-slate-500 font-sans">
                    Belum ada transaksi BKU recorded.
                  </td>
                </tr>
              ) : (
                filteredEntries.map((item, idx) => (
                  <tr key={item.id || idx} className={item.type === 'INFLOW' ? 'bg-indigo-950/20 hover:bg-indigo-900/30' : 'hover:bg-slate-800/40'}>
                    <td className="py-3 px-3 text-slate-300 font-sans">{formatDateIndonesian(item.date)}</td>
                    <td className="py-3 px-3 font-bold text-emerald-400">{item.proofNo}</td>
                    <td className="py-3 px-3 text-slate-400 text-[11px]">{item.accountCode}</td>
                    <td className="py-3 px-3 text-slate-200 font-sans font-medium">{item.description}</td>
                    <td className="py-3 px-3 text-right text-indigo-400 font-extrabold">
                      {item.debit > 0 ? formatRupiah(item.debit) : '-'}
                    </td>
                    <td className="py-3 px-3 text-right text-rose-400 font-extrabold">
                      {item.kredit > 0 ? formatRupiah(item.kredit) : '-'}
                    </td>
                    <td className="py-3 px-3 text-right font-extrabold text-emerald-300">
                      {formatRupiah(item.saldo)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ==========================================
// RECEIPT PRINT STUDIO COMPONENT
// ==========================================
function ReceiptPrintStudio({ transactions, accounts, settings, onPrintSingle, setActiveTab }) {
  const [selectedTxIds, setSelectedTxIds] = useState([]);
  const [docType, setDocType] = useState('kuitansi');
  const [previewMode, setPreviewMode] = useState(false);
  const [printModeType, setPrintModeType] = useState('combined');
  const [singleIndex, setSingleIndex] = useState(0);
  const [pdfLoading, setPdfLoading] = useState(false);

  const toggleSelect = (id) => {
    setSelectedTxIds(prev =>
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = () => {
    if (selectedTxIds.length === transactions.length) {
      setSelectedTxIds([]);
    } else {
      setSelectedTxIds(transactions.map(t => t.id));
    }
  };

  const selectedTxs = useMemo(() => {
    return transactions.filter(t => selectedTxIds.includes(t.id));
  }, [transactions, selectedTxIds]);

  const handlePrintClick = () => {
    if (selectedTxIds.length === 0) {
      alert("Silakan centang minimal 1 (satu) data transaksi untuk dicetak!");
      return;
    }
    setSingleIndex(0);
    setPreviewMode(true);
  };

  if (previewMode && selectedTxs.length > 0) {
    return (
      <div className="space-y-6">
        <div className="no-print bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center space-x-3">
            <button
              onClick={() => setPreviewMode(false)}
              className="bg-slate-800 hover:bg-slate-700 text-slate-200 px-3 py-2 rounded-xl text-xs font-semibold flex items-center space-x-1"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Kembali Pilih Data</span>
            </button>
            <div className="flex bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs">
              <button
                onClick={() => setPrintModeType('combined')}
                className={`px-3 py-1 rounded-lg font-bold ${printModeType === 'combined' ? 'bg-indigo-600 text-white' : 'text-slate-400'}`}
              >
                Gabungan ({selectedTxs.length})
              </button>
              <button
                onClick={() => setPrintModeType('single')}
                className={`px-3 py-1 rounded-lg font-bold ${printModeType === 'single' ? 'bg-indigo-600 text-white' : 'text-slate-400'}`}
              >
                Satuan (Per Halaman)
              </button>
            </div>
          </div>

          <div className="flex items-center space-x-3">
            <button
              onClick={() => generateDirectPDF(
                printModeType === 'combined' ? selectedTxs : [selectedTxs[singleIndex]],
                docType,
                settings,
                `Massal_${docType}_${Date.now()}.pdf`,
                setPdfLoading
              )}
              disabled={pdfLoading}
              className="bg-amber-600 hover:bg-amber-500 text-white font-bold px-4 py-2 rounded-xl text-xs flex items-center space-x-1.5 shadow-md transition disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              <span>{pdfLoading ? 'Memproses PDF...' : '💾 Simpan PDF'}</span>
            </button>

            <button
              onClick={() => triggerNativePrintWindow('mass-print-container', `Cetak Massal ${docType}`)}
              className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-4 py-2 rounded-xl text-xs flex items-center space-x-1.5 shadow-md shadow-emerald-950/40"
            >
              <Printer className="w-4 h-4" />
              <span>🖨️ Cetak Printer</span>
            </button>
          </div>
        </div>

        {printModeType === 'single' && (
          <div className="no-print bg-slate-900 border border-slate-800 p-3 rounded-xl flex items-center justify-between text-xs max-w-2xl mx-auto">
            <button
              disabled={singleIndex === 0}
              onClick={() => setSingleIndex(prev => Math.max(0, prev - 1))}
              className="px-3 py-1.5 bg-slate-800 text-slate-200 rounded-lg disabled:opacity-40 font-semibold"
            >
              &larr; Sebelumnya
            </button>
            <span className="font-bold text-indigo-400">
              Dokumen Ke-{singleIndex + 1} dari {selectedTxs.length} ({selectedTxs[singleIndex].receiptNo})
            </span>
            <button
              disabled={singleIndex === selectedTxs.length - 1}
              onClick={() => setSingleIndex(prev => Math.min(selectedTxs.length - 1, prev + 1))}
              className="px-3 py-1.5 bg-slate-800 text-slate-200 rounded-lg disabled:opacity-40 font-semibold"
            >
              Selanjutnya &rarr;
            </button>
          </div>
        )}

        <div id="mass-print-container" className="space-y-8 bg-white p-6 rounded-2xl border border-slate-300 shadow-inner">
          {printModeType === 'combined' ? (
            selectedTxs.map((tx, idx) => (
              <div key={tx.id} className={idx > 0 ? 'page-break pt-6' : ''}>
                {docType === 'kuitansi' && <OfficialReceiptCard tx={tx} settings={settings} />}
                {docType === 'nota_dinas' && <NotaDinasCard tx={tx} settings={settings} />}
                {docType === 'tanda_terima' && <TandaTerimaCard tx={tx} settings={settings} />}
              </div>
            ))
          ) : (
            <div>
              {docType === 'kuitansi' && <OfficialReceiptCard tx={selectedTxs[singleIndex]} settings={settings} />}
              {docType === 'nota_dinas' && <NotaDinasCard tx={selectedTxs[singleIndex]} settings={settings} />}
              {docType === 'tanda_terima' && <TandaTerimaCard tx={selectedTxs[singleIndex]} settings={settings} />}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center">
            <Printer className="w-5 h-5 text-indigo-400 mr-2" />
            Studio Cetak Kuitansi, Nota Dinas & Tanda Terima
          </h2>
          <p className="text-xs text-slate-400">Pilih jenis dokumen lalu centang transaksi untuk dicetak satuan atau massal</p>
        </div>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4 text-xs border-b border-slate-800 pb-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-slate-300">Jenis Dokumen:</span>
            <div className="flex bg-slate-950 p-1 rounded-xl border border-slate-800">
              <button
                onClick={() => setDocType('kuitansi')}
                className={`px-3 py-1.5 rounded-lg font-bold transition ${
                  docType === 'kuitansi' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                📄 Kuitansi BOSP
              </button>
              <button
                onClick={() => setDocType('nota_dinas')}
                className={`px-3 py-1.5 rounded-lg font-bold transition ${
                  docType === 'nota_dinas' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                📝 Nota Dinas
              </button>
              <button
                onClick={() => setDocType('tanda_terima')}
                className={`px-3 py-1.5 rounded-lg font-bold transition ${
                  docType === 'tanda_terima' ? 'bg-amber-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                ✍️ Tanda Terima Perorangan
              </button>
            </div>
          </div>

          <div className="flex items-center space-x-2">
            <button
              onClick={toggleSelectAll}
              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg text-xs font-semibold"
            >
              {selectedTxIds.length === transactions.length ? 'Batal Pilih Semua' : 'Centang Semua'}
            </button>

            <button
              onClick={handlePrintClick}
              className="bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-500 hover:to-emerald-400 text-white font-bold px-4 py-1.5 rounded-lg text-xs shadow-md shadow-emerald-950/40 flex items-center space-x-1.5"
            >
              <Printer className="w-4 h-4" />
              <span>Pratinjau & Cetak ({selectedTxIds.length})</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-950 border-b border-slate-800 text-slate-400 uppercase tracking-wider text-[10px]">
                <th className="py-3 px-3 text-center w-10">Pilih</th>
                <th className="py-3 px-3">No Kuitansi</th>
                <th className="py-3 px-3">Tanggal</th>
                <th className="py-3 px-3">Uraian Belanja</th>
                <th className="py-3 px-3">Penerima</th>
                <th className="py-3 px-3 text-right">Nominal</th>
                <th className="py-3 px-3 text-center">Aksi Cepat</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {transactions.map(tx => {
                const isSelected = selectedTxIds.includes(tx.id);
                return (
                  <tr key={tx.id} className={`hover:bg-slate-800/40 transition ${isSelected ? 'bg-indigo-950/30' : ''}`}>
                    <td className="py-3 px-3 text-center">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelect(tx.id)}
                        className="w-4 h-4 accent-indigo-600 rounded cursor-pointer"
                      />
                    </td>
                    <td className="py-3 px-3 font-mono font-bold text-emerald-400">{tx.receiptNo}</td>
                    <td className="py-3 px-3 text-slate-300">{formatDateIndonesian(tx.date)}</td>
                    <td className="py-3 px-3 text-slate-200 font-medium">{tx.purpose}</td>
                    <td className="py-3 px-3 text-slate-300">
                      {tx.recipientName}
                      {tx.recipientType === 'perorangan' && (
                        <span className="ml-1.5 px-1.5 py-0.5 bg-amber-950 text-amber-300 border border-amber-800 rounded text-[9px] font-bold">
                          Perorangan
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-extrabold text-white">{formatRupiah(tx.amount)}</td>
                    <td className="py-3 px-3 text-center">
                      <button
                        onClick={() => onPrintSingle(tx, docType)}
                        className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-indigo-300 rounded border border-slate-700 text-[10px] font-bold"
                      >
                        Pratinjau
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ==========================================
// MASTER REKENING & IMPOR PDF BKU VIEW COMPONENT
// ==========================================
function AccountMasterView({
  accounts,
  transactions,
  plannedBkuItems,
  onAddAccount,
  onDeleteAccount,
  onAddPlannedBku,
  onDeletePlannedBku,
  onResetPlannedStatus,
  onCreateReceiptFromPlan
}) {
  const [activeSubTab, setActiveSubTab] = useState('bku_queue');
  const [showAccForm, setShowAccForm] = useState(false);
  const [accForm, setAccForm] = useState({ code: '', name: '', group: 'Belanja Barang dan Jasa', budget: 0 });

  // State Impor PDF BKU
  const [pdfParsing, setPdfParsing] = useState(false);
  const [pdfPreviewRows, setPdfPreviewRows] = useState([]);
  const [pdfFileName, setPdfFileName] = useState('');

  // Form Input 1 Item BKU
  const [bkuForm, setBkuForm] = useState({
    date: new Date().toISOString().split('T')[0],
    activityCode: '',
    bkuNo: 'BKU01',
    accountId: accounts[0]?.id || '',
    purpose: '',
    amount: 0,
    recipientType: 'toko',
    recipientName: '',
    recipientTitle: ''
  });

  const [showBulkPaste, setShowBulkPaste] = useState(false);
  const [bulkText, setBulkText] = useState('');

  // Handler Upload File PDF BKU ARKAS
  const handlePdfBkuUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPdfFileName(file.name);
    setPdfParsing(true);
    setPdfPreviewRows([]);

    try {
      const extracted = await parsePdfBkuFile(file, accounts);
      if (extracted.length === 0) {
        alert("Tidak ditemukan baris pengeluaran di dalam PDF tersebut. Pastikan file yang diunggah adalah PDF Buku Kas Umum (BKU) ARKAS yang berisi teks tabel.");
      } else {
        setPdfPreviewRows(extracted);
      }
    } catch (err) {
      console.error("PDF Parse Error:", err);
      alert("Gagal membaca file PDF: " + err.message);
    } finally {
      setPdfParsing(false);
      e.target.value = '';
    }
  };

  const togglePdfRowSelection = (id) => {
    setPdfPreviewRows(prev =>
      prev.map(r => r.id === id ? { ...r, selected: !r.selected } : r)
    );
  };

  const updatePdfRowField = (id, field, val) => {
    setPdfPreviewRows(prev =>
      prev.map(r => r.id === id ? { ...r, [field]: val } : r)
    );
  };

  const handleConfirmImportPdfRows = () => {
    const chosen = pdfPreviewRows.filter(r => r.selected);
    if (chosen.length === 0) {
      alert("Centang minimal 1 baris transaksi hasil pembacaan PDF!");
      return;
    }

    const formattedItems = chosen.map(item => ({
      ...item,
      individualRecipients: item.recipientType === 'perorangan' && item.recipientName
        ? [{ id: `ir-pdf-${Date.now()}-${Math.random()}`, name: item.recipientName, role: 'Penerima', qtyDesc: '1 Keg', amount: item.amount }]
        : []
    }));

    onAddPlannedBku(formattedItems);
    setPdfPreviewRows([]);
    setPdfFileName('');
    alert(`Berhasil mengimpor ${formattedItems.length} transaksi dari PDF BKU ke daftar antrean!`);
  };

  const handleAddSingleBku = (e) => {
    e.preventDefault();
    if (!bkuForm.purpose.trim() || !bkuForm.amount || Number(bkuForm.amount) <= 0) {
      alert("Uraian transaksi dan nominal wajib diisi!");
      return;
    }
    const selectedAcc = accounts.find(a => a.id === bkuForm.accountId) || accounts[0];
    const newItem = {
      id: `PLAN-${Date.now()}`,
      date: bkuForm.date,
      activityCode: bkuForm.activityCode || '',
      bkuNo: bkuForm.bkuNo || 'BKU',
      accountCode: selectedAcc ? selectedAcc.code : '5.1.02.01.01.0024',
      accountName: selectedAcc ? selectedAcc.name : '',
      purpose: bkuForm.purpose,
      amount: Number(bkuForm.amount) || 0,
      recipientType: bkuForm.recipientType,
      recipientName: bkuForm.recipientName,
      recipientTitle: bkuForm.recipientTitle || (bkuForm.recipientType === 'perorangan' ? 'Penerima Langsung' : 'Penyedia / Toko'),
      individualRecipients: bkuForm.recipientType === 'perorangan'
        ? [{ id: `ir-${Date.now()}`, name: bkuForm.recipientName || '', role: bkuForm.recipientTitle || 'Penerima', qtyDesc: '1 Keg', amount: Number(bkuForm.amount) || 0 }]
        : [],
      isUsed: false
    };

    onAddPlannedBku([newItem]);
    setBkuForm(prev => ({
      ...prev,
      activityCode: '',
      purpose: '',
      amount: 0,
      recipientName: '',
      recipientTitle: ''
    }));
  };

  const handleBulkParseSubmit = () => {
    if (!bulkText.trim()) return;
    const lines = bulkText.trim().split('\n');
    const parsedItems = [];

    lines.forEach((line, idx) => {
      const cols = line.includes('\t')
        ? line.split('\t')
        : line.includes('|')
        ? line.split('|')
        : line.split(';');

      if (cols.length >= 3) {
        const rawDate = cols[0]?.trim();
        const bkuNo = cols[1]?.trim() || `BKU-${String(idx + 1).padStart(2, '0')}`;
        const accCode = cols[2]?.trim() || '5.1.02.01.01.0024';
        const purpose = cols[3]?.trim() || cols[2]?.trim() || 'Belanja BOS';
        const rawAmt = (cols[4] || cols[3] || '0').replace(/[^0-9]/g, '');
        const recName = cols[5]?.trim() || '';
        const recTypeRaw = (cols[6]?.trim() || '').toLowerCase();

        let formattedDate = new Date().toISOString().split('T')[0];
        if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
          formattedDate = rawDate;
        } else if (/^\d{2}[\/\-]\d{2}[\/\-]\d{4}$/.test(rawDate)) {
          const parts = rawDate.split(/[\/\-]/);
          formattedDate = `${parts[2]}-${parts[1]}-${parts[0]}`;
        }

        const matchedAcc = accounts.find(a => a.code === accCode);
        const amt = parseInt(rawAmt, 10) || 0;
        const isPerorangan = recTypeRaw.includes('orang') || recTypeRaw.includes('perorangan');

        if (amt > 0) {
          parsedItems.push({
            id: `PLAN-BULK-${Date.now()}-${idx}`,
            date: formattedDate,
            bkuNo,
            accountCode: accCode,
            accountName: matchedAcc ? matchedAcc.name : purpose,
            purpose,
            amount: amt,
            recipientType: isPerorangan ? 'perorangan' : 'toko',
            recipientName: recName,
            recipientTitle: isPerorangan ? 'Penerima Langsung' : 'Toko / Penyedia',
            individualRecipients: isPerorangan
              ? [{ id: `ir-b-${Date.now()}-${idx}`, name: recName, role: 'Penerima', qtyDesc: '1 Keg', amount: amt }]
              : [],
            isUsed: false
          });
        }
      }
    });

    if (parsedItems.length === 0) {
      alert("Format baris tidak terbaca. Pastikan setiap baris memiliki minimal: Tanggal | No Bukti | Kode Rekening | Uraian | Nominal");
      return;
    }

    onAddPlannedBku(parsedItems);
    setBulkText('');
    setShowBulkPaste(false);
    alert(`Berhasil memasukkan ${parsedItems.length} transaksi BKU ke daftar antrean!`);
  };

  const handleAccountSubmit = (e) => {
    e.preventDefault();
    if (!accForm.code.trim() || !accForm.name.trim()) {
      alert("Kode dan Nama Rekening wajib diisi!");
      return;
    }
    onAddAccount({ id: `A-${Date.now()}`, ...accForm, budget: Number(accForm.budget) || 0 });
    setAccForm({ code: '', name: '', group: 'Belanja Barang dan Jasa', budget: 0 });
    setShowAccForm(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center">
            <FolderTree className="w-5 h-5 text-indigo-400 mr-2" />
            Master Kode Rekening & Impor Data BKU
          </h2>
          <p className="text-xs text-slate-400">Lampirkan file PDF BKU ARKAS atau masukkan transaksi BKU di sini agar tinggal dipilih saat membuat kuitansi</p>
        </div>

        <div className="flex bg-slate-900 p-1 rounded-xl border border-slate-800 text-xs">
          <button
            onClick={() => setActiveSubTab('bku_queue')}
            className={`px-3.5 py-2 rounded-lg font-bold transition flex items-center space-x-1.5 ${
              activeSubTab === 'bku_queue' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <ClipboardList className="w-4 h-4" />
            <span>1. Impor PDF & Daftar BKU ({plannedBkuItems.length})</span>
          </button>
          <button
            onClick={() => setActiveSubTab('master_codes')}
            className={`px-3.5 py-2 rounded-lg font-bold transition flex items-center space-x-1.5 ${
              activeSubTab === 'master_codes' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <FolderTree className="w-4 h-4" />
            <span>2. Daftar Kode Rekening ({accounts.length})</span>
          </button>
        </div>
      </div>

      {activeSubTab === 'bku_queue' ? (
        <div className="space-y-6">
          {/* KOTAK UNGGAH PDF BKU ARKAS */}
          <div className="bg-gradient-to-r from-indigo-950/90 via-slate-900 to-emerald-950/50 border border-indigo-600/50 rounded-2xl p-5 space-y-4 shadow-md">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-white flex items-center">
                  <FileUp className="w-4 h-4 text-emerald-400 mr-2" />
                  Lampirkan & Ekstrak Otomatis File PDF BKU (ARKAS)
                </h3>
                <p className="text-[11px] text-slate-300 mt-0.5">
                  Pilih file <strong>.PDF</strong> Buku Kas Umum dari ARKAS Anda. Sistem akan otomatis membaca Tanggal, No. Bukti, Kode Rekening, Uraian, dan Nominal.
                </p>
              </div>

              <div className="shrink-0">
                <input
                  type="file"
                  accept=".pdf,application/pdf"
                  onChange={handlePdfBkuUpload}
                  className="hidden"
                  id="pdf-bku-upload"
                  disabled={pdfParsing}
                />
                <label
                  htmlFor="pdf-bku-upload"
                  className="cursor-pointer inline-flex items-center space-x-2 bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-500 hover:to-indigo-400 text-white font-bold px-4 py-2.5 rounded-xl text-xs shadow-lg shadow-indigo-950/50 transition"
                >
                  {pdfParsing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Membaca Isi PDF BKU...</span>
                    </>
                  ) : (
                    <>
                      <Upload className="w-4 h-4" />
                      <span>📄 Pilih File PDF BKU</span>
                    </>
                  )}
                </label>
              </div>
            </div>

            {/* PRATINJAU HASIL EKSTRAKSI PDF BKU */}
            {pdfPreviewRows.length > 0 && (
              <div className="bg-slate-950 border border-emerald-600/50 rounded-2xl p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                  <div>
                  <h3 className="text-sm font-bold text-white flex items-center">
                    <FileUp className="w-4 h-4 text-emerald-400 mr-2" />
                    Lampirkan & Ekstrak Otomatis File PDF BKU (ARKAS)
                  </h3>
                  <p className="text-[11px] text-slate-300 mt-0.5">
                    Otomatis membaca 6 kolom utama: <strong>Tanggal, Kode Kegiatan, Kode Rekening, Nomor Bukti, Uraian, & Pengeluaran</strong>.
                  </p>
                </div>
                  <div className="flex space-x-2">
                    <button
                      type="button"
                      onClick={() => { setPdfPreviewRows([]); setPdfFileName(''); }}
                      className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmImportPdfRows}
                      className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold shadow"
                    >
                      ✓ Masukkan ({pdfPreviewRows.filter(r => r.selected).length}) ke Daftar BKU
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto max-h-80">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-900 border-b border-slate-800 text-slate-400 text-[10px] uppercase">
                        <th className="py-2 px-2 text-center w-8">Pilih</th>
                        <th className="py-2 px-2">Tanggal</th>
                        <th className="py-2 px-2">Kode Keg.</th>
                        <th className="py-2 px-2">Kode Rekening</th>
                        <th className="py-2 px-2">No. Bukti</th>
                        <th className="py-2 px-2">Uraian Transaksi</th>
                        <th className="py-2 px-2 text-right">Pengeluaran (Rp)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {pdfPreviewRows.map(row => (
                        <tr key={row.id} className={row.selected ? 'bg-indigo-950/20' : 'opacity-50'}>
                          <td className="py-2 px-2 text-center">
                            <input
                              type="checkbox"
                              checked={row.selected}
                              onChange={() => togglePdfRowSelection(row.id)}
                              className="w-4 h-4 accent-emerald-500 rounded cursor-pointer"
                            />
                          </td>
                          <td className="py-2 px-2 text-slate-300 whitespace-nowrap">{formatDateIndonesian(row.date)}</td>
                          <td className="py-2 px-2">
                            <input
                              type="text"
                              value={row.activityCode || ''}
                              onChange={(e) => updatePdfRowField(row.id, 'activityCode', e.target.value)}
                              placeholder="07.12.02"
                              className="w-20 bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-amber-300 font-mono text-xs"
                            />
                          </td>
                          <td className="py-2 px-2 font-mono text-slate-400 whitespace-nowrap">{row.accountCode}</td>
                          <td className="py-2 px-2 font-mono text-indigo-300 font-bold whitespace-nowrap">{row.bkuNo}</td>
                          <td className="py-2 px-2">
                            <input
                              type="text"
                              value={row.purpose}
                              onChange={(e) => updatePdfRowField(row.id, 'purpose', e.target.value)}
                              className="w-full min-w-[180px] bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white text-xs"
                            />
                          </td>
                          <td className="py-2 px-2 text-right font-extrabold text-emerald-400 whitespace-nowrap">
                            {formatRupiah(row.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          {/* FORM TAMBAH DATA BKU MANUAL */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <h3 className="text-xs font-bold text-emerald-400 uppercase tracking-wider flex items-center">
                <PlusCircle className="w-4 h-4 mr-1.5" /> Atau Masukkan Transaksi BKU Secara Manual
              </h3>
              <button
                type="button"
                onClick={() => setShowBulkPaste(!showBulkPaste)}
                className="text-xs font-semibold bg-indigo-950 hover:bg-indigo-900 text-indigo-300 border border-indigo-700/60 px-3 py-1.5 rounded-xl transition"
              >
                {showBulkPaste ? 'Tutup Paste Massal' : '📋 Paste Teks Banyak Transaksi Sekaligus'}
              </button>
            </div>

            {showBulkPaste && (
              <div className="bg-slate-950 border border-indigo-700/50 rounded-xl p-4 space-y-3 text-xs">
                <p className="text-slate-300 font-semibold">
                  Tempel (Paste) baris transaksi dari Excel dengan pemisah tanda pipa <code className="text-emerald-400">|</code> :
                </p>
                <p className="text-[11px] text-slate-400 font-mono bg-slate-900 p-2 rounded border border-slate-800">
                  Tanggal | No Bukti BKU | Kode Rekening | Uraian Transaksi | Nominal | Nama Penerima | Jenis (toko/perorangan)<br/>
                  Contoh: 2026-08-10 | BKU06 | 5.1.02.02.01.0013 | Honorarium Tenaga Kebersihan | 400000 | Siti Aminah | perorangan
                </p>
                <textarea
                  rows={4}
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  placeholder="Tempel data baris BKU di sini..."
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl p-3 text-white font-mono text-xs"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleBulkParseSubmit}
                    className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-4 py-2 rounded-xl text-xs"
                  >
                    Proses & Masukkan Ke Daftar BKU
                  </button>
                </div>
              </div>
            )}

            <form onSubmit={handleAddSingleBku} className="grid grid-cols-1 sm:grid-cols-6 gap-3 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">Tanggal</label>
                <input
                  type="date"
                  value={bkuForm.date}
                  onChange={(e) => setBkuForm({ ...bkuForm, date: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white"
                  required
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Kode Kegiatan</label>
                <input
                  type="text"
                  placeholder="07.12.02"
                  value={bkuForm.activityCode}
                  onChange={(e) => setBkuForm({ ...bkuForm, activityCode: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-amber-300 font-mono"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">No. Bukti</label>
                <input
                  type="text"
                  placeholder="BKU06"
                  value={bkuForm.bkuNo}
                  onChange={(e) => setBkuForm({ ...bkuForm, bkuNo: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-indigo-300 font-mono font-bold"
                />
              </div>

              <div className="sm:col-span-3">
                <label className="block text-slate-400 mb-1">Kode Rekening</label>
                <select
                  value={bkuForm.accountId}
                  onChange={(e) => {
                    const acc = accounts.find(a => a.id === e.target.value);
                    setBkuForm({
                      ...bkuForm,
                      accountId: e.target.value,
                      purpose: acc ? acc.name.replace(/^\[.*?\]\s*/, '') : bkuForm.purpose
                    });
                  }}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-slate-200 font-mono"
                >
                  {accounts.map(acc => (
                    <option key={acc.id} value={acc.id}>{acc.code} - {acc.name}</option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-3">
                <label className="block text-slate-400 mb-1">Uraian</label>
                <input
                  type="text"
                  placeholder="Contoh: Transport Rapat / Beli Kertas HVS"
                  value={bkuForm.purpose}
                  onChange={(e) => setBkuForm({ ...bkuForm, purpose: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white"
                  required
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Pengeluaran (Rp)</label>
                <input
                  type="number"
                  placeholder="500000"
                  value={bkuForm.amount || ''}
                  onChange={(e) => setBkuForm({ ...bkuForm, amount: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-emerald-400 font-bold"
                  required
                />
              </div>

              <div className="sm:col-span-2 flex items-end">
                <button
                  type="submit"
                  className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-2 px-4 rounded-xl shadow-md transition flex items-center justify-center space-x-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>Simpan ke Daftar BKU</span>
                </button>
              </div>
            </form>
          </div>

          {/* TABEL DAFTAR TRANSAKSI BKU YANG SIAP DIBUATKAN KUITANSI */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-sm">
            <div className="p-4 border-b border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-white">Daftar Transaksi BKU Tersimpan</h3>
                <p className="text-[11px] text-slate-400">Klik tombol <strong>"Buat Kuitansi"</strong> pada baris transaksi yang ingin Anda cetak kuitansi & tanda terimanya</p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-950 border-b border-slate-800 text-slate-400 uppercase tracking-wider text-[10px]">
                    <th className="py-3 px-3">Tanggal</th>
                    <th className="py-3 px-3">Kode Keg.</th>
                    <th className="py-3 px-3">Kode Rekening</th>
                    <th className="py-3 px-3">No. Bukti</th>
                    <th className="py-3 px-3">Uraian</th>
                    <th className="py-3 px-3 text-right">Pengeluaran (Rp)</th>
                    <th className="py-3 px-3 text-center">Status</th>
                    <th className="py-3 px-3 text-center">Buat Dokumen</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {plannedBkuItems.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="text-center py-8 text-slate-500">
                        Belum ada data BKU yang dimasukkan. Silakan unggah file PDF BKU atau isi formulir di atas.
                      </td>
                    </tr>
                  ) : (
                    plannedBkuItems.map(plan => (
                      <tr key={plan.id} className={`hover:bg-slate-800/40 transition ${plan.isUsed ? 'opacity-60' : ''}`}>
                        <td className="py-3 px-3 text-slate-300 whitespace-nowrap">{formatDateIndonesian(plan.date)}</td>
                        <td className="py-3 px-3 font-mono text-amber-300 font-semibold">{plan.activityCode || '-'}</td>
                        <td className="py-3 px-3 font-mono text-slate-400">{plan.accountCode}</td>
                        <td className="py-3 px-3 font-mono font-bold text-indigo-300">{plan.bkuNo}</td>
                        <td className="py-3 px-3 text-slate-200 font-medium">{plan.purpose}</td>
                        <td className="py-3 px-3 text-right font-extrabold text-emerald-400 whitespace-nowrap">{formatRupiah(plan.amount)}</td>
                        <td className="py-3 px-3 text-center">
                          {plan.isUsed ? (
                            <span className="px-2 py-0.5 bg-emerald-950 text-emerald-400 border border-emerald-800 rounded text-[10px] font-bold">
                              ✓ Selesai
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 bg-amber-950 text-amber-300 border border-amber-800 rounded text-[10px] font-bold">
                              Siap
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-center">
                          <div className="flex justify-center items-center flex-wrap gap-1">
                            <button
                              onClick={() => onCreateReceiptFromPlan({ ...plan, recipientType: 'toko' })}
                              className="px-2 py-1 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-[10px] font-bold shadow"
                              title="Buat Kuitansi & Nota Dinas (Toko/Penyedia)"
                            >
                              Kuitansi / Nota
                            </button>
                            <button
                              onClick={() => onCreateReceiptFromPlan({ ...plan, recipientType: 'perorangan' })}
                              className="px-2 py-1 bg-amber-600 hover:bg-amber-500 text-white rounded-lg text-[10px] font-bold shadow"
                              title="Buat Tanda Terima Perorangan"
                            >
                              Tanda Terima
                            </button>
                            {plan.isUsed && (
                              <button
                                onClick={() => onResetPlannedStatus(plan.id)}
                                className="p-1 text-slate-400 hover:text-white"
                                title="Tandai Belum Dicatat"
                              >
                                <RefreshCw className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              onClick={() => onDeletePlannedBku(plan.id)}
                              className="p-1 text-rose-400 hover:text-rose-300"
                              title="Hapus dari daftar BKU"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        /* TAB 2: MASTER KODE REKENING ARKAS */
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              onClick={() => setShowAccForm(!showAccForm)}
              className="bg-indigo-600 hover:bg-indigo-500 text-white font-bold px-4 py-2 rounded-xl text-xs flex items-center space-x-1.5 shadow-md"
            >
              <PlusCircle className="w-4 h-4" />
              <span>+ Tambah Kode Rekening Baru</span>
            </button>
          </div>

          {showAccForm && (
            <form onSubmit={handleAccountSubmit} className="bg-slate-900 border border-slate-800 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">Kode Rekening</label>
                <input
                  type="text"
                  placeholder="5.1.02.01.01.0024"
                  value={accForm.code}
                  onChange={(e) => setAccForm({ ...accForm, code: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white font-mono"
                  required
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Uraian / Nama Rekening</label>
                <input
                  type="text"
                  placeholder="Belanja Alat/Bahan untuk Kegiatan Kantor"
                  value={accForm.name}
                  onChange={(e) => setAccForm({ ...accForm, name: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white"
                  required
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Kelompok Belanja</label>
                <select
                  value={accForm.group}
                  onChange={(e) => setAccForm({ ...accForm, group: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white"
                >
                  <option value="Belanja Honorarium">Belanja Honorarium</option>
                  <option value="Belanja Barang dan Jasa">Belanja Barang dan Jasa</option>
                  <option value="Belanja Operasional">Belanja Operasional</option>
                  <option value="Belanja Pemeliharaan">Belanja Pemeliharaan</option>
                  <option value="Belanja Perjalanan Dinas">Belanja Perjalanan Dinas</option>
                  <option value="Belanja Modal">Belanja Modal</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Anggaran Pagu (Rp)</label>
                <div className="flex space-x-2">
                  <input
                    type="number"
                    placeholder="10000000"
                    value={accForm.budget}
                    onChange={(e) => setAccForm({ ...accForm, budget: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-emerald-400 font-bold"
                  />
                  <button
                    type="submit"
                    className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-3 rounded-xl"
                  >
                    Simpan
                  </button>
                </div>
              </div>
            </form>
          )}

          <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-950 border-b border-slate-800 text-slate-400 uppercase tracking-wider text-[10px]">
                    <th className="py-3 px-3">Kode Rekening</th>
                    <th className="py-3 px-3">Uraian Rekening Belanja</th>
                    <th className="py-3 px-3">Kelompok</th>
                    <th className="py-3 px-3 text-right">Pagu RKAS (Rp)</th>
                    <th className="py-3 px-3 text-right">Realisasi (Rp)</th>
                    <th className="py-3 px-3 text-right">Sisa Anggaran (Rp)</th>
                    <th className="py-3 px-3 text-center">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {accounts.map(acc => {
                    const spent = transactions
                      .filter(t => t.accountCode === acc.code && t.status !== 'Dibatalkan')
                      .reduce((sum, c) => sum + (Number(c.amount) || 0), 0);
                    const sisa = (acc.budget || 0) - spent;

                    return (
                      <tr key={acc.id} className="hover:bg-slate-800/40 transition">
                        <td className="py-3 px-3 font-mono font-bold text-indigo-300">{acc.code}</td>
                        <td className="py-3 px-3 text-slate-200 font-medium">{acc.name}</td>
                        <td className="py-3 px-3 text-slate-400">{acc.group}</td>
                        <td className="py-3 px-3 text-right font-bold text-white">{formatRupiah(acc.budget)}</td>
                        <td className="py-3 px-3 text-right font-extrabold text-emerald-400">{formatRupiah(spent)}</td>
                        <td className="py-3 px-3 text-right font-extrabold text-amber-400">{formatRupiah(sisa)}</td>
                        <td className="py-3 px-3 text-center">
                          <button
                            onClick={() => onDeleteAccount(acc.id)}
                            className="p-1 text-rose-400 hover:text-rose-300 hover:bg-rose-950/40 rounded"
                            title="Hapus Kode Rekening"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ==========================================
// REKAPITULASI ANGGARAN VIEW
// ==========================================
function BudgetRecapView({ accounts, transactions }) {
  const groupRecap = useMemo(() => {
    const map = {};
    accounts.forEach(acc => {
      const groupName = acc.group || 'Belanja Lainnya';
      if (!map[groupName]) {
        map[groupName] = { group: groupName, budget: 0, spent: 0 };
      }
      map[groupName].budget += Number(acc.budget) || 0;
    });

    transactions.forEach(tx => {
      if (tx.status !== 'Dibatalkan') {
        const groupName = tx.expenseGroup || 'Belanja Barang dan Jasa';
        if (!map[groupName]) {
          map[groupName] = { group: groupName, budget: 0, spent: 0 };
        }
        map[groupName].spent += Number(tx.amount) || 0;
      }
    });

    return Object.values(map);
  }, [accounts, transactions]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center">
            <PieIcon className="w-5 h-5 text-indigo-400 mr-2" />
            Rekapitulasi Realisasi Anggaran Per Kelompok Belanja
          </h2>
          <p className="text-xs text-slate-400">Ringkasan penyerapan dana BOS berdasarkan kategori komponen belanja</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {groupRecap.map((item, idx) => {
          const pct = item.budget > 0 ? ((item.spent / item.budget) * 100).toFixed(1) : 0;
          return (
            <div key={idx} className="bg-slate-900 border border-slate-800 p-5 rounded-2xl space-y-3 shadow-sm">
              <div className="flex justify-between items-start">
                <h3 className="font-bold text-sm text-white">{item.group}</h3>
                <span className="text-xs font-bold text-emerald-400 bg-emerald-950/60 border border-emerald-800 px-2 py-0.5 rounded-full">
                  {pct}%
                </span>
              </div>
              <div className="space-y-1 text-xs">
                <div className="flex justify-between text-slate-400">
                  <span>Target Anggaran:</span>
                  <span className="font-mono text-slate-200">{formatRupiah(item.budget)}</span>
                </div>
                <div className="flex justify-between text-slate-400">
                  <span>Realisasi Belanja:</span>
                  <span className="font-mono text-emerald-400 font-bold">{formatRupiah(item.spent)}</span>
                </div>
                <div className="flex justify-between text-slate-400">
                  <span>Sisa Alokasi:</span>
                  <span className="font-mono text-amber-400">{formatRupiah(item.budget - item.spent)}</span>
                </div>
              </div>
              <div className="w-full bg-slate-950 h-2 rounded-full overflow-hidden border border-slate-800">
                <div className="bg-gradient-to-r from-indigo-500 to-emerald-400 h-full rounded-full" style={{ width: `${Math.min(pct, 100)}%` }}></div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ==========================================
// LAPORAN BOS OFFICIAL VIEW
// ==========================================
function BosReportsView({ transactions, settings, selectedYear }) {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center">
            <FileSpreadsheet className="w-5 h-5 text-indigo-400 mr-2" />
            Laporan Pertanggungjawaban (LPJ) BOS Official
          </h2>
          <p className="text-xs text-slate-400">Format laporan resmi K7 / Laporan Realisasi Penggunaan Dana BOS</p>
        </div>
        <button
          onClick={() => triggerNativePrintWindow('k7-report-print-area', 'Laporan K7 LPJ BOS')}
          className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-4 py-2 rounded-xl text-xs flex items-center space-x-1.5 shadow-md shadow-emerald-950/40"
        >
          <Printer className="w-4 h-4" />
          <span>Cetak Form K7 LPJ</span>
        </button>
      </div>

      <div id="k7-report-print-area" className="bg-white text-black p-8 rounded-none border border-slate-300 font-sans text-xs space-y-6 printable-area">
        <div className="text-center space-y-1">
          <h3 className="font-bold text-sm uppercase">REKAPITULASI REALISASI PENGGUNAAN DANA BOSP REGULER</h3>
          <h4 className="font-bold text-xs uppercase">{settings.schoolName}</h4>
          <p className="text-[11px]">PERIODE TAHUN ANGGARAN {selectedYear}</p>
        </div>

        <table className="w-full border-collapse border border-black text-center text-[11px]">
          <thead>
            <tr className="bg-slate-100 font-bold">
              <th className="border border-black p-2 w-10">No</th>
              <th className="border border-black p-2">Kode Rekening</th>
              <th className="border border-black p-2">Komponen Belanja / Uraian</th>
              <th className="border border-black p-2 text-right">Jumlah Realisasi (Rp)</th>
            </tr>
          </thead>
          <tbody>
            {transactions.map((tx, idx) => (
              <tr key={tx.id}>
                <td className="border border-black p-2 font-mono">{idx + 1}</td>
                <td className="border border-black p-2 font-mono">{tx.accountCode}</td>
                <td className="border border-black p-2 text-left">{tx.purpose}</td>
                <td className="border border-black p-2 text-right font-mono font-bold">{formatRupiah(tx.amount)}</td>
              </tr>
            ))}
            <tr className="font-bold bg-slate-100">
              <td colSpan={3} className="border border-black p-2 text-center">TOTAL REALISASI PENGELUARAN</td>
              <td className="border border-black p-2 text-right font-mono">{formatRupiah(transactions.reduce((acc, c) => acc + (Number(c.amount) || 0), 0))}</td>
            </tr>
          </tbody>
        </table>

        <div className="flex justify-between pt-8 text-xs font-semibold">
          <div className="text-center w-64">
            <p>Mengetahui,</p>
            <p>Kepala Sekolah</p>
            <div className="h-16"></div>
            <p className="font-bold underline">{settings.principalName}</p>
            <p className="text-[10px]">NIP. {settings.principalNip}</p>
          </div>
          <div className="text-center w-64">
            <p>{settings.receiptCity}, 31 Desember {selectedYear}</p>
            <p>Bendahara BOSP,</p>
            <div className="h-16"></div>
            <p className="font-bold underline">{settings.treasurerName}</p>
            <p className="text-[10px]">NIP. {settings.treasurerNip}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

// ==========================================
// ARSIP DOKUMEN VAULT VIEW
// ==========================================
function DocumentArchiveView({ transactions, onViewProof }) {
  const transactionsWithProof = useMemo(() => {
    return transactions.filter(t => t.proofFiles && t.proofFiles.length > 0);
  }, [transactions]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center">
            <Archive className="w-5 h-5 text-indigo-400 mr-2" />
            Arsip Digital Bukti Transaksi Vault
          </h2>
          <p className="text-xs text-slate-400">Penyimpanan terpusat nota, faktur, dan bukti fisik pengeluaran BOS</p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
        {transactionsWithProof.length === 0 ? (
          <div className="col-span-full text-center py-12 bg-slate-900 border border-slate-800 rounded-2xl text-slate-500 text-xs">
            Belum ada berkas lampiran bukti fisik yang diunggah.
          </div>
        ) : (
          transactionsWithProof.map(tx => (
            <div key={tx.id} className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3 hover:border-indigo-600/50 transition">
              <div className="flex justify-between items-start">
                <span className="font-mono text-xs font-bold text-emerald-400">{tx.receiptNo}</span>
                <span className="text-[10px] bg-slate-800 text-slate-300 px-2 py-0.5 rounded font-mono">{formatDateIndonesian(tx.date)}</span>
              </div>
              <p className="text-xs font-semibold text-white line-clamp-2">{tx.purpose}</p>
              <div className="flex items-center justify-between pt-2 text-xs border-t border-slate-800">
                <span className="font-bold text-white">{formatRupiah(tx.amount)}</span>
                <button
                  onClick={() => onViewProof(tx)}
                  className="px-2.5 py-1 bg-indigo-950 text-indigo-300 hover:bg-indigo-900 rounded-lg text-[10px] font-bold border border-indigo-800 flex items-center"
                >
                  <Eye className="w-3 h-3 mr-1" />
                  <span>Lihat {tx.proofFiles.length} Berkas</span>
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

// ==========================================
// BACKUP & RESTORE VIEW
// ==========================================
function BackupRestoreView({ allState, onRestore, onReset }) {
  const handleExportJSON = () => {
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(allState, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute("href", dataStr);
    downloadAnchor.setAttribute("download", `BACKUP_DATABASE_BOS_${Date.now()}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  const handleImportJSON = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const parsed = JSON.parse(event.target.result);
        onRestore(parsed);
      } catch (err) {
        alert("File JSON tidak valid atau rusak!");
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div>
        <h2 className="text-xl font-bold text-white flex items-center">
          <Database className="w-5 h-5 text-indigo-400 mr-2" />
          Backup & Restorasi Data Sistem
        </h2>
        <p className="text-xs text-slate-400">Ekspor data untuk mengamankan data transaksi atau impor data cadangan</p>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-6 shadow-sm">
        <div className="space-y-2">
          <h3 className="text-sm font-bold text-white">1. Ekspor Cadangan Data (JSON Backup)</h3>
          <p className="text-xs text-slate-400">Unduh seluruh file data transaksi, daftar BKU, master rekening, dan pengaturan sekolah ke komputer Anda.</p>
          <button
            onClick={handleExportJSON}
            className="bg-indigo-600 hover:bg-indigo-500 text-white font-bold px-4 py-2 rounded-xl text-xs flex items-center space-x-2 shadow-md"
          >
            <Download className="w-4 h-4" />
            <span>Unduh File Backup Database</span>
          </button>
        </div>

        <div className="border-t border-slate-800 pt-4 space-y-2">
          <h3 className="text-sm font-bold text-white">2. Pulihkan / Restore Data Dari File JSON</h3>
          <p className="text-xs text-slate-400">Unggah file cadangan JSON yang telah Anda ekspor sebelumnya untuk mengembalikan data.</p>
          <input
            type="file"
            accept=".json"
            onChange={handleImportJSON}
            className="text-xs text-slate-400 file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-slate-800 file:text-indigo-300 hover:file:bg-slate-700 cursor-pointer"
          />
        </div>

        <div className="border-t border-slate-800 pt-4 space-y-2">
          <h3 className="text-sm font-bold text-rose-400">3. Reset Database Ke Pengaturan Standar</h3>
          <p className="text-xs text-slate-400">Kembalikan aplikasi ke kondisi awal. Perhatian: Seluruh transaksi buatan Anda akan terhapus!</p>
          <button
            onClick={onReset}
            className="bg-rose-950/80 hover:bg-rose-900 text-rose-300 border border-rose-800 font-bold px-4 py-2 rounded-xl text-xs flex items-center space-x-2"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Reset Seluruh Database</span>
          </button>
        </div>
      </div>
    </div>
  );
}

// ==========================================
// PENGATURAN SEKOLAH VIEW
// ==========================================
function SchoolSettingsView({ settings, onSave }) {
  const [form, setForm] = useState(settings);

  const handleSubmit = (e) => {
    e.preventDefault();
    onSave(form);
  };

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div>
        <h2 className="text-xl font-bold text-white flex items-center">
          <Settings className="w-5 h-5 text-indigo-400 mr-2" />
          Pengaturan Sekolah & Pejabat BOS
        </h2>
        <p className="text-xs text-slate-400">Konfigurasi data sekolah yang akan tampil di KOP Surat, Kuitansi & Tanda Terima</p>
      </div>

      <form onSubmit={handleSubmit} className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4 text-xs shadow-sm">
        <div>
          <label className="block text-slate-300 font-medium mb-1">Nama Satuan Pendidikan / Sekolah</label>
          <input
            type="text"
            value={form.schoolName}
            onChange={(e) => setForm({ ...form, schoolName: e.target.value })}
            className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white font-semibold"
            required
          />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-slate-300 font-medium mb-1">Nama Kepala Sekolah</label>
            <input
              type="text"
              value={form.principalName}
              onChange={(e) => setForm({ ...form, principalName: e.target.value })}
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white"
              required
            />
          </div>
          <div>
            <label className="block text-slate-300 font-medium mb-1">NIP Kepala Sekolah</label>
            <input
              type="text"
              value={form.principalNip}
              onChange={(e) => setForm({ ...form, principalNip: e.target.value })}
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white font-mono"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-slate-300 font-medium mb-1">Nama Bendahara BOS</label>
            <input
              type="text"
              value={form.treasurerName}
              onChange={(e) => setForm({ ...form, treasurerName: e.target.value })}
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white"
              required
            />
          </div>
          <div>
            <label className="block text-slate-300 font-medium mb-1">NIP Bendahara BOS</label>
            <input
              type="text"
              value={form.treasurerNip}
              onChange={(e) => setForm({ ...form, treasurerNip: e.target.value })}
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white font-mono"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-slate-300 font-medium mb-1">Kota / Kabupaten Penandatanganan</label>
            <input
              type="text"
              value={form.receiptCity}
              onChange={(e) => setForm({ ...form, receiptCity: e.target.value })}
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white"
              required
            />
          </div>
          <div>
            <label className="block text-slate-300 font-medium mb-1">Total Pagu BOS (Rp)</label>
            <input
              type="number"
              value={form.paguBOS}
              onChange={(e) => setForm({ ...form, paguBOS: Number(e.target.value) || 0 })}
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-emerald-400 font-extrabold"
              required
            />
          </div>
        </div>

        <div>
          <label className="block text-slate-300 font-medium mb-1">URL Gambar Logo KOP Surat (Barabai / HST)</label>
          <input
            type="text"
            value={form.kopSuratLogoUrl}
            onChange={(e) => setForm({ ...form, kopSuratLogoUrl: e.target.value })}
            className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-slate-300 text-[11px]"
          />
        </div>

        <div className="pt-2 flex justify-end">
          <button
            type="submit"
            className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-6 py-2.5 rounded-xl text-xs shadow-lg shadow-emerald-950/40"
          >
            Simpan Perubahan Pengaturan
          </button>
        </div>
      </form>
    </div>
  );
}

// ==========================================
// AUXILIARY MODALS COMPONENTS
// ==========================================
function OfficialReceiptModal({ tx, initialDocType, settings, onClose }) {
  const [docType, setDocType] = useState(initialDocType);
  const [pdfLoading, setPdfLoading] = useState(false);

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto no-print">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-3xl overflow-hidden shadow-2xl space-y-4 my-8">
        <div className="p-4 bg-slate-950 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-sm text-white">Pratinjau Dokumen</span>
            <div className="flex bg-slate-900 p-1 rounded-xl border border-slate-800 text-xs">
              <button
                onClick={() => setDocType('kuitansi')}
                className={`px-3 py-1 rounded-lg font-bold transition ${docType === 'kuitansi' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}`}
              >
                📄 Kuitansi BOSP
              </button>
              <button
                onClick={() => setDocType('nota_dinas')}
                className={`px-3 py-1 rounded-lg font-bold transition ${docType === 'nota_dinas' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'}`}
              >
                📝 Nota Dinas
              </button>
              <button
                onClick={() => setDocType('tanda_terima')}
                className={`px-3 py-1 rounded-lg font-bold transition ${docType === 'tanda_terima' ? 'bg-amber-600 text-white' : 'text-slate-400 hover:text-white'}`}
              >
                ✍️ Tanda Terima Perorangan
              </button>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 text-slate-400 hover:text-white rounded-lg bg-slate-800">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 bg-slate-950 max-h-[75vh] overflow-y-auto">
          <div id="single-doc-print-area">
            {docType === 'kuitansi' && <OfficialReceiptCard tx={tx} settings={settings} />}
            {docType === 'nota_dinas' && <NotaDinasCard tx={tx} settings={settings} />}
            {docType === 'tanda_terima' && <TandaTerimaCard tx={tx} settings={settings} />}
          </div>
        </div>

        <div className="p-4 bg-slate-950 border-t border-slate-800 flex items-center justify-between text-xs">
          <button onClick={onClose} className="px-4 py-2 bg-slate-800 text-slate-300 font-semibold rounded-xl">
            Tutup
          </button>
          <div className="flex space-x-3">
            <button
              onClick={() => generateDirectPDF([tx], docType, settings, `${docType}_${tx.receiptNo.replace(/\//g, '-')}.pdf`, setPdfLoading)}
              disabled={pdfLoading}
              className="bg-amber-600 hover:bg-amber-500 text-white font-bold px-4 py-2 rounded-xl text-xs flex items-center space-x-1.5 shadow-md transition disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              <span>{pdfLoading ? 'Memproses PDF...' : '💾 Simpan PDF'}</span>
            </button>
            <button
              onClick={() => triggerNativePrintWindow('single-doc-print-area', `${docType} - ${tx.receiptNo}`)}
              className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-5 py-2 rounded-xl shadow-md flex items-center space-x-1.5"
            >
              <Printer className="w-4 h-4" />
              <span>🖨️ Cetak Printer</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function ProofViewerModal({ tx, onClose }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-2xl p-6 space-y-4">
        <div className="flex justify-between items-center border-b border-slate-800 pb-3">
          <h3 className="font-bold text-sm text-white">Lampiran Bukti Fisik ({tx.receiptNo})</h3>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="space-y-4 max-h-[60vh] overflow-y-auto">
          {tx.proofFiles && tx.proofFiles.map(file => (
            <div key={file.id} className="space-y-2">
              <p className="text-xs text-slate-300 font-semibold">{file.name} ({file.size})</p>
              {file.type && file.type.startsWith('image/') ? (
                <img src={file.url} alt={file.name} className="max-h-96 w-auto mx-auto rounded-xl border border-slate-800 object-contain" />
              ) : (
                <div className="p-4 bg-slate-950 rounded-xl text-xs text-slate-400 text-center">
                  Dokumen PDF / Berkas non-gambar. <a href={file.url} target="_blank" rel="noreferrer" className="text-indigo-400 underline font-bold">Buka File</a>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function PostSaveOptionsModal({ tx, onClose, onPrint, onNew, onViewBKU, onDashboard }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-md p-6 space-y-5 text-center shadow-2xl">
        <div className="w-12 h-12 bg-emerald-950 text-emerald-400 border border-emerald-800 rounded-full flex items-center justify-center mx-auto">
          <CheckCircle className="w-6 h-6" />
        </div>
        <div>
          <h3 className="text-lg font-bold text-white">Transaksi Berhasil Disimpan!</h3>
          <p className="text-xs text-slate-400 mt-1">
            Kuitansi <span className="font-mono font-bold text-emerald-400">{tx.receiptNo}</span> telah tercatat di BKU & laporan.
          </p>
        </div>
        <div className="space-y-2 text-xs">
          <button
            onClick={() => onPrint('kuitansi')}
            className="w-full py-2.5 bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-500 hover:to-emerald-400 text-white font-bold rounded-xl shadow-md flex items-center justify-center space-x-2"
          >
            <Printer className="w-4 h-4" />
            <span>Cetak Kuitansi & Nota Dinas Sekarang</span>
          </button>
          {tx.recipientType === 'perorangan' && (
            <button
              onClick={() => onPrint('tanda_terima')}
              className="w-full py-2.5 bg-amber-600 hover:bg-amber-500 text-white font-bold rounded-xl shadow-md flex items-center justify-center space-x-2"
            >
              <Users className="w-4 h-4" />
              <span>Cetak Daftar Tanda Terima Perorangan</span>
            </button>
          )}
          <button
            onClick={onNew}
            className="w-full py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold rounded-xl border border-slate-700 flex items-center justify-center space-x-2"
          >
            <PlusCircle className="w-4 h-4 text-emerald-400" />
            <span>+ Pilih Transaksi BKU Lainnya</span>
          </button>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              onClick={onViewBKU}
              className="py-2 bg-slate-950 hover:bg-slate-800 text-indigo-300 rounded-xl border border-slate-800 font-semibold"
            >
              Lihat BKU
            </button>
            <button
              onClick={onDashboard}
              className="py-2 bg-slate-950 hover:bg-slate-800 text-slate-400 rounded-xl border border-slate-800 font-semibold"
            >
              Ke Dashboard
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function DeleteConfirmModal({ tx, onClose, onConfirmDelete, onMarkCancelled }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-md p-6 space-y-4 text-center">
        <div className="w-12 h-12 bg-rose-950 text-rose-400 border border-rose-800 rounded-full flex items-center justify-center mx-auto">
          <AlertTriangle className="w-6 h-6" />
        </div>
        <div>
          <h3 className="text-base font-bold text-white">Konfirmasi Penghapusan Data</h3>
          <p className="text-xs text-slate-400 mt-1">
            Transaksi <span className="font-mono font-bold text-emerald-400">{tx.receiptNo}</span> nominal {formatRupiah(tx.amount)}.
          </p>
        </div>
        <div className="space-y-2 text-xs pt-2">
          <button
            onClick={() => onMarkCancelled(tx.id)}
            className="w-full py-2.5 bg-amber-950 text-amber-300 hover:bg-amber-900 rounded-xl font-bold border border-amber-800"
          >
            Tandai Dibatalkan (Nomor Kuitansi Tetap Disimpan)
          </button>
          <button
            onClick={() => onConfirmDelete(tx.id)}
            className="w-full py-2.5 bg-rose-600 hover:bg-rose-500 text-white rounded-xl font-bold"
          >
            Hapus Permanen Dari Database
          </button>
          <button onClick={onClose} className="w-full py-2 bg-slate-800 text-slate-400 rounded-xl">
            Batal
          </button>
        </div>
      </div>
    </div>
  );
}

function AddInflowModal({ selectedYear, onClose, onSave }) {
  const [form, setForm] = useState({
    year: selectedYear,
    date: new Date().toISOString().split('T')[0],
    proofNo: 'BBU03',
    description: 'Terima Dana BOSP Tahap 1',
    amount: 0
  });

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!form.amount || form.amount <= 0) {
      alert("Nominal dana masuk harus lebih dari 0!");
      return;
    }
    onSave({ id: `INF-${Date.now()}`, ...form, amount: Number(form.amount) || 0 });
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-md p-6 space-y-4">
        <div className="flex justify-between items-center border-b border-slate-800 pb-3">
          <h3 className="font-bold text-sm text-white">Pencatatan Penerimaan Transfer Dana BOS</h3>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <div>
            <label className="block text-slate-400 mb-1">Tanggal Terima Transfer</label>
            <input
              type="date"
              value={form.date}
              onChange={(e) => setForm({ ...form, date: e.target.value })}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white"
              required
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Nomor Bukti Bank / Saldo</label>
            <input
              type="text"
              value={form.proofNo}
              onChange={(e) => setForm({ ...form, proofNo: e.target.value })}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-emerald-400 font-mono font-bold"
              required
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Keterangan Penerimaan</label>
            <input
              type="text"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white"
              required
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Jumlah Nominal Masuk (Rp)</label>
            <input
              type="number"
              value={form.amount}
              onChange={(e) => setForm({ ...form, amount: e.target.value })}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-indigo-400 font-extrabold text-sm"
              required
            />
          </div>
          <div className="pt-2 flex justify-end space-x-2">
            <button type="button" onClick={onClose} className="px-4 py-2 bg-slate-800 text-slate-300 rounded-xl">
              Batal
            </button>
            <button type="submit" className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-xl">
              Simpan Penerimaan
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}