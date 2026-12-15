# Das gemeinsame Projekt für mehrere Websites (#409). Die erste ist Kutscher,
# umgezogen aus vollrad-werkverzeichnis. Jede Website hat im Pages-Projekt ihren
# eigenen Branch und damit die Adresse <kennung>.werkverzeichnis-c25.pages.dev (#443);
# auf den Produktions-Branch main (werkverzeichnis-c25.pages.dev) baut keine.
projekt_id          = "kuenstlerseiten"
kuenstler           = "kutscher"
github_verbindung   = "werkverzeichnis"
github_repo         = "allen-ziegenfus/werkverzeichnis"
branch              = "main"
pages_branch        = "kutscher"
seiten_url          = "https://kutscher.werkverzeichnis-c25.pages.dev"
pages_projekt       = "werkverzeichnis"
cloudflare_konto_id = "cf3fa9a06c8f2e93e24fa3eeaa80b783"
web_schluessel      = "web"
web_adressen        = ["https://werkverzeichnis-c25.pages.dev/*", "https://*.werkverzeichnis-c25.pages.dev/*"]
# Derselbe R2-Bucket wie bisher: Die Webversionen liegen schon dort, nach Künstler:in getrennt.
bilder_bucket = "werkverzeichnis-bilder"
