# Das gemeinsame Projekt für mehrere Websites (#409). Die erste ist Kutscher,
# die aus vollrad-werkverzeichnis herzieht; bis zum Umstellen baut sie auf den
# Pages-Branch „test“ (test.werkverzeichnis-c25.pages.dev), die Live-Seite
# bleibt beim alten Projekt. seiten_url ist die Live-Adresse: Die Testseite
# verweist mit ihren kanonischen Links dorthin.
projekt_id          = "kuenstlerseiten"
kuenstler           = "kutscher"
github_verbindung   = "werkverzeichnis"
github_repo         = "allen-ziegenfus/werkverzeichnis"
branch              = "main"
pages_branch        = "test"
seiten_url          = "https://main.werkverzeichnis-c25.pages.dev"
pages_projekt       = "werkverzeichnis"
cloudflare_konto_id = "cf3fa9a06c8f2e93e24fa3eeaa80b783"
web_schluessel      = "web"
web_adressen        = ["https://werkverzeichnis-c25.pages.dev/*", "https://*.werkverzeichnis-c25.pages.dev/*"]
# Derselbe R2-Bucket wie bisher: Die Webversionen liegen schon dort, nach Künstler:in getrennt.
bilder_bucket = "werkverzeichnis-bilder"
