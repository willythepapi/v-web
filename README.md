# V-WEB | Windows işlem havuzu (pilot)

V-Engine ve VFlow'dan bağımsızdır. Windows 10/11 veya uyumlu Windows Server x64 içindir. Node.js paketin içindedir. Kaynak dosyaları ve Windows ZIP'i ayrı yayımlanır. Bu, RAM/VRAM'i veya GHz'i tek bilgisayarda birleştirmez. Bu sürüm CPU ile sınırlı test ve parçalara ayrılmış gzip işlerini çalıştırır. GPU işi, müşteriyi kesin algılama, keyfî uygulama çalıştırma ve uzaktan masaüstü yoktur.

## Tek bilgisayarda ilk güvenli test

1. ZIP'in sağlama toplamını doğrula. Windows ZIP'e internet işareti eklediyse Özellikler > Engellemeyi kaldır seçeneğini ZIP için kullan, sonra yeni bir klasöre çıkar. Gizli dosyaları bu pakete ekleme.
2. **Relay-Setup.cmd** çalıştır. Adres olarak **127.0.0.1** gir. Bu işlem yalnız yerel bağlantı açar. Pencereyi açık bırak. Sonraki açılışlarda aynı kimliği **Relay.cmd** kullanır.
3. **Isci-Olustur.cmd** ile bu bilgisayara isim ver. Oluşan **worker.json** yalnız o işçinin anahtarıdır.
4. Bir defaya mahsus **Worker-Install.cmd** dosyasına sağ tıkla, yönetici olarak çalıştır. Kurulum bağlantıyı ve sertifikayı önce sınar; başarılı olursa **V-WEB Worker** görevini başlatır ve Windows başlangıcına kaydeder. Yeniden başlatma veya sonradan giriş gerekmez. Görev yerel yönetici yetkisiyle çalışmaz.
5. **Ana-Bilgisayar.cmd** tarafından verilen yerel bağlantıyı tarayıcıda aç. PC adını ve ölçümleri gör; **Test işi gönder** ile çalıştığını doğrula.

## Kiralık sunucu + laptop

Relay'i her zaman açık olacak sunucuda çalıştır. İlk kurulumda evden erişilebilir **DNS veya IPv4 adresini** gir. Sunucu güvenlik duvarında TCP 7443'ü sadece izinli kaynak IP'lere veya özel VPN ağına aç. Bu paket port açmaz, VPN veya ağ yönlendirmesi kurmaz. Relay penceresi açık kalır; sunucuyu yeniden başlatırsan **Relay.cmd** ile yeniden başlat. Bu pilotta yalnız işçiler açılışta otomatik çalışır.

Sunucudaki **relay-private/controller.json** dosyasını güvenli, özel bir yolla laptopta paketin yanına kopyala. USB'de taşıyacaksan şifreli sakla. Bu dosya yönetim yetkisi verir; işçilere veya GitHub'a gönderme. Her işçi için ayrı **worker.json** üret ve yalnız o bilgisayara kopyala. İşçi kurulduktan sonra buradaki taşıma kopyasını güvenle kaldırabilirsin. Ana panel ve işçiler yalnız relay'e bağlanır. Ev tarafında dışarıya dinleyen port veya ağ paylaşımı açılmaz. Kullanıcı adları ve görev trafiği TLS ile gider. İşçiler komut veya internet adresi alamaz; yalnız tanımlı işlemleri yaparlar.

Görev sıklığı **Kapalı / Seyrek / Dengeli / Hazır oldukça** olarak değişir. Bu CPU yüzdesi veya RAM kotası değildir. Bir işçiye aynı anda bir küçük iş verilir. RAM az veya makine yük altındaysa yeni görev almaz; düşük işlem önceliği kullanır. Bu, kafe yazılımının müşteri oturumu sinyaliyle doğrulanmadı. Müşteri bilgisayarlarına yaymadan önce boş bir PC'de ölç.

İşçileri durdurmak için Windows Görev Zamanlayıcı'da **V-WEB Worker** görevini durdur veya devre dışı bırak. Kullanıcı/ağ hesabı ve güvenlik yazılımı ayarlarını değiştirmez. Yönetici kasıtlı olarak durdurabilir. Kayıp veya riskli anahtarı yönetim tarafından iptal et:
```powershell
.\node.exe .\vweb.cjs revoke .\controller.json ISCI_ID
```

Gzip: 8 MiB'ye kadar yerel veri; her parça bağımsız sıkıştırılır, sonuç birleştirilmiş standart gzip üyeleridir. Relay sonuçları asıl girdiyle doğrular. İş kuyruğu bellektedir; relay yeniden başlarsa bekleyen işler yeniden gönderilir. Özet ve ölçümler tahmini/işçi tarafından bildirilir; güvenliği bozulan bir işçinin bildirimleri güvenilir değildir.
```powershell
.\node.exe .\vweb.cjs gzip .\controller.json .\ornek.bin .\ornek.bin.gz
```

## Automatic worker updates (0.1.1 and later)

The installed launcher checks the project's latest stable GitHub release about every 15 minutes. It accepts only the Ed25519-signed worker module and ignores old versions. If the network or signature check fails, the current worker keeps running. An in-flight job is allowed to finish before the code switch. This does not auto-update the portable controller, the relay, Node.js, or the Windows startup registration. An older 0.1.0 worker requires one manual replacement. Do not copy the administrator controller configuration to a worker.

İşçi güncellemeleri imzalı ve otomatik. Ana panel, relay ve Node.js çalışma zamanı bu yolla güncellenmez. Bir iş devam ediyorsa kod geçişi işi kesmez.