// =============================================================================
// Çap Qəbul Sistemi — Veb Səhifə Konfiqurasiyası
// Bu faylı öz Supabase layihənizin məlumatları ilə yeniləyin.
// QEYD: Buraya YALNIZ "anon / publishable" açarı yazın.
// HEÇ VAXT "service_role" açarını buraya yazmayın!
// =============================================================================

window.CAP_CONFIG = {
  // Mağazanızın adı (veb səhifədə və çap afişasında görünəcək)
  SHOP_NAME: "Papatya Çap Mərkəzi",

  // Müştərilərə göstəriləcək qısa və sabit ünvan (deploy etdikdən sonra yeniləyin)
  SHORT_DISPLAY_URL: "ehusenyliinbox.github.io/cap",

  // İsteğe bağlı əlaqə nömrəsi və ya WhatsApp (boş buraxıla bilər)
  SUPPORT_PHONE: "",

  // Supabase layihə URL-i (məsələn: https://abcdefghijklm.supabase.co)
  SUPABASE_URL: "https://mmxgajzioivxjkdzoueh.supabase.co",

  // Supabase "anon public" açarı (Project Settings -> API bölməsindən)
  SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im1teGdhanppb2l2eGprZHpvdWVoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzNzA5NjksImV4cCI6MjExMTk0Njk2OX0.Ygc9NUFQBkr8qYDBwrsqTDKc5Obh0ivgFy6rUQUASTo",

  // Supabase Storage bucket və cədvəl adları (schema.sql ilə eyni olmalıdır)
  BUCKET_NAME: "print-files",
  TABLE_NAME: "print_uploads",

  // Maksimum fayl ölçüsü (MB) və bir dəfəyə seçilə bilən maksimum fayl sayı
  MAX_FILE_SIZE_MB: 25,
  MAX_FILES_PER_SUBMIT: 10,

  // İcazə verilən fayl uzantıları
  ALLOWED_EXTENSIONS: [
    ".pdf",
    ".jpg",
    ".jpeg",
    ".png",
    ".webp",
    ".doc",
    ".docx",
    ".xls",
    ".xlsx",
    ".ppt",
    ".pptx",
    ".txt"
  ]
};
