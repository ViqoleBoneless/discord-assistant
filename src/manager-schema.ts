// Generated from the V1 command catalog. Native validation remains authoritative.
export const managerSchema = [
  {
    "name": "backup-create",
    "description": "Sunucunun tüm rollerini, kanallarını, kategorilerini ve izinlerini evrensel kodla yedekler",
    "options": []
  },
  {
    "name": "backup-delete",
    "description": "Kayıtlı bir sunucu yedeğini veritabanından siler",
    "options": [
      {
        "autocomplete": true,
        "type": 3,
        "name": "code",
        "name_localizations": {
          "tr": "kod"
        },
        "description": "The backup code to delete",
        "description_localizations": {
          "tr": "Silmek istediğiniz yedek kodu"
        },
        "required": true
      }
    ]
  },
  {
    "name": "backup-info",
    "description": "Belirli bir evrensel yedek kodunun detaylarını görüntüler",
    "options": [
      {
        "autocomplete": true,
        "type": 3,
        "name": "code",
        "name_localizations": {
          "tr": "kod"
        },
        "description": "The backup code to inspect",
        "description_localizations": {
          "tr": "İncelemek istediğiniz yedek kodu"
        },
        "required": true
      }
    ]
  },
  {
    "name": "backup-list",
    "description": "Bu sunucu için alınmış kayıtlı yedekleri listeler",
    "options": []
  },
  {
    "name": "backup-load",
    "description": "Evrensel bir yedek kodunu kullanarak sunucuya kanalları, rolleri ve izinleri kurar",
    "options": [
      {
        "autocomplete": true,
        "type": 3,
        "name": "code",
        "name_localizations": {
          "tr": "kod"
        },
        "description": "Universal backup code to load (e.g. BK-XXXX-XXXX-XXXX)",
        "description_localizations": {
          "tr": "Yüklemek istediğiniz evrensel yedek kodu (Örn: BK-XXXX-XXXX-XXXX)"
        },
        "required": true
      }
    ]
  },
  {
    "name": "backup-schedule",
    "description": "Sunucu için otomatik periyodik yedekleme takvimi kurar veya kapatır",
    "options": [
      {
        "type": 3,
        "choices": [
          {
            "name": "Aktif Et (Enable)",
            "value": "enable"
          },
          {
            "name": "Kapat (Disable)",
            "value": "disable"
          },
          {
            "name": "Mevcut Durumu Görüntüle",
            "value": "status"
          }
        ],
        "name": "state",
        "name_localizations": {
          "tr": "durum"
        },
        "description": "Enable or disable automated backups",
        "description_localizations": {
          "tr": "Otomatik yedeklemeyi aç veya kapat"
        },
        "required": true
      },
      {
        "type": 3,
        "choices": [
          {
            "name": "Haftalık (Önerilen)",
            "value": "weekly"
          },
          {
            "name": "Günlük",
            "value": "daily"
          }
        ],
        "name": "frequency",
        "name_localizations": {
          "tr": "siklik"
        },
        "description": "Backup frequency (daily or weekly)",
        "description_localizations": {
          "tr": "Yedekleme sıklığı (Günlük veya Haftalık)"
        },
        "required": false
      }
    ]
  },
  {
    "name": "channel-transcript",
    "description": "Kanal mesajlarının pixel-perfect HTML yedeğini (transcript) oluşturur ve dosya olarak verir",
    "options": [
      {
        "channel_types": [
          0,
          5,
          2
        ],
        "name": "channel",
        "name_localizations": {
          "tr": "kanal"
        },
        "description": "Channel to create transcript for (defaults to current channel)",
        "description_localizations": {
          "tr": "Yedeği alınacak kanal (Boş bırakılırsa bu kanalın yedeği alınır)"
        },
        "required": false,
        "type": 7
      },
      {
        "max_value": 1000,
        "min_value": 0,
        "type": 4,
        "name": "limit",
        "name_localizations": {
          "tr": "miktar"
        },
        "description": "Number of messages to backup (1 - 1000, 0 = All messages)",
        "description_localizations": {
          "tr": "Yedeklenecek mesaj sayısı (1 - 1000, 0 veya boş = Tüm mesajlar)"
        },
        "required": false
      },
      {
        "name": "ephemeral",
        "name_localizations": {
          "tr": "gizli"
        },
        "description": "Make transcript visible only to you (Default: False)",
        "description_localizations": {
          "tr": "Yedek dosyasını yalnızca size özel (gizli) olarak gönder (Varsayılan: Hayır)"
        },
        "required": false,
        "type": 5
      }
    ]
  },
  {
    "name": "lockdown",
    "description": "Acil durumlarda kanalları toplu olarak kilitler veya kilitlerini açar",
    "options": [
      {
        "type": 3,
        "choices": [
          {
            "name": "Lock (Close Send Messages)",
            "value": "lock"
          },
          {
            "name": "Unlock (Open Send Messages)",
            "value": "unlock"
          }
        ],
        "name": "state",
        "name_localizations": {
          "tr": "durum"
        },
        "description": "Lock or unlock channels?",
        "description_localizations": {
          "tr": "Kanallar kilitlensin mi açılsın mı?"
        },
        "required": true
      },
      {
        "type": 3,
        "choices": [
          {
            "name": "All Text Channels on Server",
            "value": "all"
          },
          {
            "name": "Only a Specific Category",
            "value": "category"
          }
        ],
        "name": "scope",
        "name_localizations": {
          "tr": "kapsam"
        },
        "description": "Which channels should be affected?",
        "description_localizations": {
          "tr": "Hangi kanallar etkilensin?"
        },
        "required": true
      },
      {
        "channel_types": [
          4
        ],
        "name": "category",
        "name_localizations": {
          "tr": "kategori"
        },
        "description": "Select category if scope is category",
        "description_localizations": {
          "tr": "Kapsam kategori ise kategoriyi seçin"
        },
        "required": false,
        "type": 7
      }
    ]
  },
  {
    "name": "category-clear",
    "description": "Bir kategorinin altındaki tüm kanalları toplu olarak siler (Kategori kendisi kalır)",
    "options": [
      {
        "channel_types": [
          4
        ],
        "name": "category",
        "name_localizations": {
          "tr": "kategori"
        },
        "description": "The category to empty",
        "description_localizations": {
          "tr": "İçi boşaltılacak kategori"
        },
        "required": true,
        "type": 7
      }
    ]
  },
  {
    "name": "category-delete",
    "description": "Seçilen kategoriyi VE altındaki tüm kanalları sunucudan tamamen siler",
    "options": [
      {
        "channel_types": [
          4
        ],
        "name": "category",
        "name_localizations": {
          "tr": "kategori"
        },
        "description": "The category to delete",
        "description_localizations": {
          "tr": "Silinecek kategori"
        },
        "required": true,
        "type": 7
      }
    ]
  },
  {
    "name": "category-perms",
    "description": "Bir kategorideki tüm alt kanallarda seçilen rolün izinlerini toplu değiştirir",
    "options": [
      {
        "channel_types": [
          4
        ],
        "name": "category",
        "name_localizations": {
          "tr": "kategori"
        },
        "description": "The category whose permissions will be updated",
        "description_localizations": {
          "tr": "İzinleri düzenlenecek kategori"
        },
        "required": true,
        "type": 7
      },
      {
        "name": "role",
        "name_localizations": {
          "tr": "rol"
        },
        "description": "Role whose permissions will be updated",
        "description_localizations": {
          "tr": "İzni düzenlenecek rol"
        },
        "required": true,
        "type": 8
      },
      {
        "type": 3,
        "choices": [
          {
            "name": "View Channel: Allow",
            "value": "view_allow"
          },
          {
            "name": "View Channel: Deny (Hide)",
            "value": "view_deny"
          },
          {
            "name": "Send Messages: Allow",
            "value": "send_allow"
          },
          {
            "name": "Send Messages: Deny",
            "value": "send_deny"
          },
          {
            "name": "Connect: Allow",
            "value": "connect_allow"
          },
          {
            "name": "Connect: Deny",
            "value": "connect_deny"
          },
          {
            "name": "Speak: Allow",
            "value": "speak_allow"
          },
          {
            "name": "Speak: Deny",
            "value": "speak_deny"
          },
          {
            "name": "Reset Permissions (Neutral)",
            "value": "reset"
          }
        ],
        "name": "action",
        "name_localizations": {
          "tr": "islem"
        },
        "description": "Permission action to apply",
        "description_localizations": {
          "tr": "Uygulanacak izin işlemi"
        },
        "required": true
      },
      {
        "name": "apply_to_category",
        "name_localizations": {
          "tr": "kategori_kendisine_de_uygula"
        },
        "description": "Apply to parent category itself too? (Default: True)",
        "description_localizations": {
          "tr": "Kategorinin ana izinlerine de uygulansın mı? (Varsayılan: Evet)"
        },
        "required": false,
        "type": 5
      }
    ]
  },
  {
    "name": "category-sort",
    "description": "Bir kategori altındaki kanalları alfabetik veya türlerine göre sıralar",
    "options": [
      {
        "channel_types": [
          4
        ],
        "name": "category",
        "name_localizations": {
          "tr": "kategori"
        },
        "description": "Category whose channels will be sorted",
        "description_localizations": {
          "tr": "Kanalları sıralanacak kategori"
        },
        "required": true,
        "type": 7
      },
      {
        "type": 3,
        "choices": [
          {
            "name": "Alphabetical (A ➔ Z)",
            "value": "az"
          },
          {
            "name": "Reverse Alphabetical (Z ➔ A)",
            "value": "za"
          },
          {
            "name": "Text First Then Voice (Type & A-Z)",
            "value": "type-az"
          }
        ],
        "name": "order",
        "name_localizations": {
          "tr": "siralama"
        },
        "description": "Sort order",
        "description_localizations": {
          "tr": "Sıralama düzeni"
        },
        "required": true
      }
    ]
  },
  {
    "name": "channel-bulk-create",
    "description": "Virgülle ayrılmış liste ile tek komutta birden fazla kanal açar",
    "options": [
      {
        "type": 3,
        "name": "names",
        "name_localizations": {
          "tr": "isimler"
        },
        "description": "Names of channels to create (separated by comma: chat, rules, bot-commands)",
        "description_localizations": {
          "tr": "Oluşturulacak kanal isimleri (Virgülle ayırın: sohbet, kurallar, bot-komut)"
        },
        "required": true
      },
      {
        "type": 3,
        "choices": [
          {
            "name": "Text Channels",
            "value": "text"
          },
          {
            "name": "Voice Channels",
            "value": "voice"
          }
        ],
        "name": "type",
        "name_localizations": {
          "tr": "tur"
        },
        "description": "Channel type",
        "description_localizations": {
          "tr": "Kanal türü"
        },
        "required": true
      },
      {
        "channel_types": [
          4
        ],
        "name": "category",
        "name_localizations": {
          "tr": "kategori"
        },
        "description": "Which category should channels be created under?",
        "description_localizations": {
          "tr": "Hangi kategorinin altında açılsın?"
        },
        "required": false,
        "type": 7
      }
    ]
  },
  {
    "name": "channel-bulk-delete",
    "description": "Filtreye göre (isim kelimesi veya kategorisiz) kanalları toplu olarak siler",
    "options": [
      {
        "type": 3,
        "name": "keyword",
        "name_localizations": {
          "tr": "kelime"
        },
        "description": "Delete channels containing this keyword (e.g. test, temp)",
        "description_localizations": {
          "tr": "İsminde bu kelime geçen kanalları sil (Örn: test, gecici)"
        },
        "required": false
      },
      {
        "channel_types": [
          4
        ],
        "name": "category",
        "name_localizations": {
          "tr": "kategori"
        },
        "description": "Filter channels only in this category",
        "description_localizations": {
          "tr": "Sadece bu kategorideki kanalları filtrele"
        },
        "required": false,
        "type": 7
      },
      {
        "name": "uncategorized",
        "name_localizations": {
          "tr": "kategorisizler"
        },
        "description": "Delete all channels not belonging to any category",
        "description_localizations": {
          "tr": "Herhangi bir kategoriye ait olmayan tüm kanalları sil"
        },
        "required": false,
        "type": 5
      }
    ]
  },
  {
    "name": "channel-clone",
    "description": "Seçilen bir kanalın tüm izinlerini ve ayarlarını kopyalayarak yeni kanal açar",
    "options": [
      {
        "name": "channel",
        "name_localizations": {
          "tr": "kanal"
        },
        "description": "The channel to clone",
        "description_localizations": {
          "tr": "Klonlanacak kanal"
        },
        "required": true,
        "type": 7
      },
      {
        "type": 3,
        "name": "new_name",
        "name_localizations": {
          "tr": "yeni_isim"
        },
        "description": "Name of the new channel (leave empty for default copy name)",
        "description_localizations": {
          "tr": "Yeni kanalın adı (Boş bırakılırsa orijinal isim kullanılır)"
        },
        "required": false
      }
    ]
  },
  {
    "name": "channel-nuke",
    "description": "Kanalın tüm izinlerini, konusunu ve sırasını koruyarak sıfırlar ve mesajları temizler",
    "options": [
      {
        "channel_types": [
          0
        ],
        "name": "channel",
        "name_localizations": {
          "tr": "kanal"
        },
        "description": "The channel to nuke (defaults to current channel)",
        "description_localizations": {
          "tr": "Sıfırlanacak metin kanalı (Boş bırakılırsa bu kanal sıfırlanır)"
        },
        "required": false,
        "type": 7
      }
    ]
  },
  {
    "name": "channel-rename",
    "description": "Kanal isimlerine toplu estetik ön ek, son ek ekler veya formatlar",
    "options": [
      {
        "type": 3,
        "choices": [
          {
            "name": "Add Prefix (e.g. 💬︱)",
            "value": "on-ek"
          },
          {
            "name": "Add Suffix (e.g. ・vip)",
            "value": "son-ek"
          },
          {
            "name": "Lowercase & Kebab-case (general-chat)",
            "value": "kebab"
          },
          {
            "name": "Remove Special Symbols & Clean",
            "value": "temizle"
          }
        ],
        "name": "action",
        "name_localizations": {
          "tr": "islem"
        },
        "description": "Type of format / renaming to apply",
        "description_localizations": {
          "tr": "Yapılacak düzenleme türü"
        },
        "required": true
      },
      {
        "type": 3,
        "name": "text",
        "name_localizations": {
          "tr": "metin"
        },
        "description": "Text or emoji for prefix/suffix (optional for other actions)",
        "description_localizations": {
          "tr": "Ön ek veya son ek için metin/emoji (Diğer işlemlerde boş bırakılabilir)"
        },
        "required": false
      },
      {
        "type": 3,
        "choices": [
          {
            "name": "All Channels (Text + Voice)",
            "value": "hepsi"
          },
          {
            "name": "Text Channels Only",
            "value": "metin"
          },
          {
            "name": "Voice Channels Only",
            "value": "ses"
          }
        ],
        "name": "target",
        "name_localizations": {
          "tr": "hedef"
        },
        "description": "Which channel types should be affected?",
        "description_localizations": {
          "tr": "Hangi kanal türleri etkilensin?"
        },
        "required": false
      },
      {
        "channel_types": [
          4
        ],
        "name": "category",
        "name_localizations": {
          "tr": "kategori"
        },
        "description": "Only format channels in this category (Optional)",
        "description_localizations": {
          "tr": "Yalnızca belirli bir kategorideki kanalları düzenle (İsteğe bağlı)"
        },
        "required": false,
        "type": 7
      }
    ]
  },
  {
    "name": "permission-edit",
    "description": "Kategori veya sunucu kapsamındaki kanallarda tek izni açın, kapatın veya nötrleyin; diğer izinler korunur.",
    "options": [
      {
        "name": "role",
        "name_localizations": {
          "tr": "rol"
        },
        "description": "Hedef rol",
        "type": 8,
        "required": true
      },
      {
        "name": "permission",
        "name_localizations": {
          "tr": "izin"
        },
        "description": "Değiştirilecek tek izin",
        "type": 3,
        "required": true,
        "choices": [
          {
            "name": "ManageChannels",
            "value": "ManageChannels"
          },
          {
            "name": "AddReactions",
            "value": "AddReactions"
          },
          {
            "name": "Stream",
            "value": "Stream"
          },
          {
            "name": "ViewChannel",
            "value": "ViewChannel"
          },
          {
            "name": "SendMessages",
            "value": "SendMessages"
          },
          {
            "name": "ManageMessages",
            "value": "ManageMessages"
          },
          {
            "name": "EmbedLinks",
            "value": "EmbedLinks"
          },
          {
            "name": "AttachFiles",
            "value": "AttachFiles"
          },
          {
            "name": "ReadMessageHistory",
            "value": "ReadMessageHistory"
          },
          {
            "name": "MentionEveryone",
            "value": "MentionEveryone"
          },
          {
            "name": "Connect",
            "value": "Connect"
          },
          {
            "name": "Speak",
            "value": "Speak"
          },
          {
            "name": "ManageRoles",
            "value": "ManageRoles"
          },
          {
            "name": "ManageWebhooks",
            "value": "ManageWebhooks"
          },
          {
            "name": "CreatePublicThreads",
            "value": "CreatePublicThreads"
          },
          {
            "name": "CreatePrivateThreads",
            "value": "CreatePrivateThreads"
          },
          {
            "name": "SendMessagesInThreads",
            "value": "SendMessagesInThreads"
          }
        ]
      },
      {
        "name": "state",
        "name_localizations": {
          "tr": "durum"
        },
        "description": "İzin durumu",
        "type": 3,
        "required": true,
        "choices": [
          {
            "name": "İzin ver",
            "value": "allow"
          },
          {
            "name": "Reddet",
            "value": "deny"
          },
          {
            "name": "Nötr (bu izin için istisnayı kaldır)",
            "value": "neutral"
          }
        ]
      },
      {
        "name": "category",
        "name_localizations": {
          "tr": "kategori"
        },
        "description": "Boş: bütün sunucu; seçili: kategori ve alt kanallar",
        "type": 7,
        "channel_types": [
          4
        ]
      },
      {
        "name": "include_parent",
        "name_localizations": {
          "tr": "kategoriye-de-uygula"
        },
        "description": "Kategorinin kendisini de güncelle",
        "type": 5
      }
    ]
  },
  {
    "name": "server-perms",
    "description": "Sunucudaki tüm kanallarda seçilen bir rolün izinlerini toplu değiştirir",
    "options": [
      {
        "name": "role",
        "name_localizations": {
          "tr": "rol"
        },
        "description": "Role whose permissions will be updated",
        "description_localizations": {
          "tr": "İzni değiştirilecek rol"
        },
        "required": true,
        "type": 8
      },
      {
        "type": 3,
        "choices": [
          {
            "name": "View Channel: Allow",
            "value": "view_allow"
          },
          {
            "name": "View Channel: Deny (Hide)",
            "value": "view_deny"
          },
          {
            "name": "Send Messages: Allow",
            "value": "send_allow"
          },
          {
            "name": "Send Messages: Deny",
            "value": "send_deny"
          },
          {
            "name": "Connect: Allow",
            "value": "connect_allow"
          },
          {
            "name": "Connect: Deny",
            "value": "connect_deny"
          },
          {
            "name": "Speak: Allow",
            "value": "speak_allow"
          },
          {
            "name": "Speak: Deny",
            "value": "speak_deny"
          },
          {
            "name": "Reset Permissions (Neutral)",
            "value": "reset"
          }
        ],
        "name": "action",
        "name_localizations": {
          "tr": "islem"
        },
        "description": "Permission action to apply",
        "description_localizations": {
          "tr": "Uygulanacak izin işlemi"
        },
        "required": true
      },
      {
        "type": 3,
        "choices": [
          {
            "name": "All Channels (Text & Voice)",
            "value": "all"
          },
          {
            "name": "Text Channels Only",
            "value": "text"
          },
          {
            "name": "Voice Channels Only",
            "value": "voice"
          }
        ],
        "name": "channel_type",
        "name_localizations": {
          "tr": "kanal_turu"
        },
        "description": "Which channels to apply to? (Default: All)",
        "description_localizations": {
          "tr": "Hangi kanallara uygulansın? (Varsayılan: Tümü)"
        },
        "required": false
      }
    ]
  },
  {
    "name": "slowmode",
    "description": "Bir kategorideki veya sunucudaki tüm metin kanallarına toplu yavaş mod ayarlar",
    "options": [
      {
        "max_value": 21600,
        "min_value": 0,
        "type": 4,
        "name": "seconds",
        "name_localizations": {
          "tr": "saniye"
        },
        "description": "Slowmode duration in seconds (0 = Disable)",
        "description_localizations": {
          "tr": "Yavaş mod süresi saniye cinsinden (0 = Yavaş modu kapat)"
        },
        "required": true
      },
      {
        "type": 3,
        "choices": [
          {
            "name": "All Server Text Channels",
            "value": "all"
          },
          {
            "name": "Only Selected Category",
            "value": "category"
          }
        ],
        "name": "scope",
        "name_localizations": {
          "tr": "kapsam"
        },
        "description": "Which channels to apply to?",
        "description_localizations": {
          "tr": "Hangi kanallara uygulansın?"
        },
        "required": true
      },
      {
        "channel_types": [
          4
        ],
        "name": "category",
        "name_localizations": {
          "tr": "kategori"
        },
        "description": "Select category if scope is category",
        "description_localizations": {
          "tr": "Kapsam kategori ise kategoriyi seçin"
        },
        "required": false,
        "type": 7
      }
    ]
  },
  {
    "name": "category-sync",
    "description": "Kategori altındaki kanalların izinlerini üst kategorisiyle senkronize eder (Sync)",
    "options": [
      {
        "channel_types": [
          4
        ],
        "name": "category",
        "name_localizations": {
          "tr": "kategori"
        },
        "description": "Category to sync (leave blank to sync all categories)",
        "description_localizations": {
          "tr": "Eşitlenecek kategori (Boş bırakılırsa tüm kategoriler eşitlenir)"
        },
        "required": false,
        "type": 7
      }
    ]
  },
  {
    "name": "purge",
    "description": "Kanalda belirtilen sayıda (1 - 100) mesajı toplu olarak temizler",
    "options": [
      {
        "name": "channel",
        "name_localizations": {
          "tr": "hedef-kanal"
        },
        "description_localizations": {
          "tr": "Mesajları temizlenecek kanal"
        },
        "description": "Target channel",
        "type": 7,
        "channel_types": [
          0,
          5
        ],
        "required": true
      },
      {
        "max_value": 100,
        "min_value": 1,
        "type": 4,
        "name": "amount",
        "name_localizations": {
          "tr": "miktar"
        },
        "description": "Number of messages to delete (1 - 100)",
        "description_localizations": {
          "tr": "Silinecek mesaj sayısı (1 - 100)"
        },
        "required": true
      },
      {
        "name": "user",
        "name_localizations": {
          "tr": "kullanici"
        },
        "description": "Only delete messages from this user (Optional)",
        "description_localizations": {
          "tr": "Yalnızca bu kullanıcının mesajlarını sil (Opsiyonel)"
        },
        "required": false,
        "type": 6
      }
    ]
  },
  {
    "name": "autorole-setup",
    "description": "Sunucuya yeni katılan üyelere ve botlara verilecek rolleri ayarlar veya kapatır",
    "options": [
      {
        "name": "member-role",
        "name_localizations": {
          "tr": "uye-rolu"
        },
        "description": "Role to assign to newly joined humans",
        "description_localizations": {
          "tr": "Yeni katılan gerçek kullanıcılara verilecek rol"
        },
        "required": false,
        "type": 8
      },
      {
        "name": "bot-role",
        "name_localizations": {
          "tr": "bot-rolu"
        },
        "description": "Role to assign to newly invited bots",
        "description_localizations": {
          "tr": "Yeni davet edilen botlara verilecek rol"
        },
        "required": false,
        "type": 8
      },
      {
        "name": "disable",
        "name_localizations": {
          "tr": "kapat"
        },
        "description": "Disable autorole functionality",
        "description_localizations": {
          "tr": "Oto-rol sistemini tamamen devre dışı bırak"
        },
        "required": false,
        "type": 5
      }
    ]
  },
  {
    "name": "role-give-all",
    "description": "Sunucudaki tüm üyelere veya seçilen kitleye bir rolü toplu olarak verir",
    "options": [
      {
        "name": "role",
        "name_localizations": {
          "tr": "rol"
        },
        "description": "The role to assign",
        "description_localizations": {
          "tr": "Verilecek rol"
        },
        "required": true,
        "type": 8
      },
      {
        "type": 3,
        "choices": [
          {
            "name": "Humans Only (No Bots)",
            "value": "humans"
          },
          {
            "name": "All Members (Humans & Bots)",
            "value": "all"
          },
          {
            "name": "Bots Only",
            "value": "bots"
          }
        ],
        "name": "target",
        "name_localizations": {
          "tr": "hedef"
        },
        "description": "Who should receive the role?",
        "description_localizations": {
          "tr": "Rol kimlere verilsin?"
        },
        "required": true
      }
    ]
  },
  {
    "name": "role-bulk-delete",
    "description": "Kriterlere uyan rolleri (boş veya belirli kelime içeren) toplu olarak siler",
    "options": [
      {
        "type": 3,
        "choices": [
          {
            "name": "Delete 0-Member Empty Roles",
            "value": "empty"
          },
          {
            "name": "Delete Roles Containing Keyword",
            "value": "name"
          }
        ],
        "name": "filter",
        "name_localizations": {
          "tr": "filtre"
        },
        "description": "Which roles to delete?",
        "description_localizations": {
          "tr": "Hangi roller silinsin?"
        },
        "required": true
      },
      {
        "type": 3,
        "name": "keyword",
        "name_localizations": {
          "tr": "kelime"
        },
        "description": "Keyword to search if filter is keyword match",
        "description_localizations": {
          "tr": "Filtre \"İsminde Belirli Kelime Geçen\" ise aranacak kelime"
        },
        "required": false
      }
    ]
  },
  {
    "name": "role-clone",
    "description": "Bir rolün tüm yetki ve ayarlarını kopyalayarak yeni bir rol oluşturur",
    "options": [
      {
        "name": "role",
        "name_localizations": {
          "tr": "rol"
        },
        "description": "The role to clone",
        "description_localizations": {
          "tr": "Klonlanacak rol"
        },
        "required": true,
        "type": 8
      },
      {
        "type": 3,
        "name": "new_name",
        "name_localizations": {
          "tr": "yeni_isim"
        },
        "description": "Name of the new duplicate role",
        "description_localizations": {
          "tr": "Yeni rolün adı"
        },
        "required": true
      },
      {
        "type": 3,
        "name": "color",
        "name_localizations": {
          "tr": "renk"
        },
        "description": "New role hex color (e.g. #FF0000 - leave blank to keep original)",
        "description_localizations": {
          "tr": "Yeni rolün rengi (HEX kodu, örn: #FF0000 - Boş bırakılırsa orijinal renk)"
        },
        "required": false
      }
    ]
  },
  {
    "name": "role-compare",
    "description": "İki rol arasındaki yetki ve sıralama farklarını karşılaştırır",
    "options": [
      {
        "name": "role1",
        "name_localizations": {
          "tr": "rol1"
        },
        "description": "First role to compare",
        "description_localizations": {
          "tr": "Karşılaştırılacak ilk rol"
        },
        "required": true,
        "type": 8
      },
      {
        "name": "role2",
        "name_localizations": {
          "tr": "rol2"
        },
        "description": "Second role to compare",
        "description_localizations": {
          "tr": "Karşılaştırılacak ikinci rol"
        },
        "required": true,
        "type": 8
      }
    ]
  },
  {
    "name": "role-assign-unassigned",
    "description": "Sunucuda hiçbir özel rolü bulunmayan tüm üyelere seçilen rolü toplu tanımlar",
    "options": [
      {
        "name": "role",
        "name_localizations": {
          "tr": "rol"
        },
        "description": "The role to assign",
        "description_localizations": {
          "tr": "Verilecek hedef rol"
        },
        "required": true,
        "type": 8
      }
    ]
  },
  {
    "name": "role-take-all",
    "description": "Sunucudaki tüm üyelerden veya seçilen kitleye ait bir rolü toplu olarak alır",
    "options": [
      {
        "name": "role",
        "name_localizations": {
          "tr": "rol"
        },
        "description": "The role to remove",
        "description_localizations": {
          "tr": "Geri alınacak rol"
        },
        "required": true,
        "type": 8
      },
      {
        "type": 3,
        "choices": [
          {
            "name": "Humans Only (No Bots)",
            "value": "humans"
          },
          {
            "name": "All Members (Humans & Bots)",
            "value": "all"
          },
          {
            "name": "Bots Only",
            "value": "bots"
          }
        ],
        "name": "target",
        "name_localizations": {
          "tr": "hedef"
        },
        "description": "Who should have the role removed from?",
        "description_localizations": {
          "tr": "Rol kimlerden alınsın?"
        },
        "required": true
      }
    ]
  },
  {
    "name": "temp-role",
    "description": "Bir üyeye belirlenen süre boyunca geçici rol tanımlar (Süre bitince otomatik alınır)",
    "options": [
      {
        "name": "user",
        "name_localizations": {
          "tr": "kullanici"
        },
        "description": "Target member",
        "description_localizations": {
          "tr": "Rolün verileceği üye"
        },
        "required": true,
        "type": 6
      },
      {
        "name": "role",
        "name_localizations": {
          "tr": "rol"
        },
        "description": "The role to assign",
        "description_localizations": {
          "tr": "Verilecek rol"
        },
        "required": true,
        "type": 8
      },
      {
        "type": 3,
        "name": "duration",
        "name_localizations": {
          "tr": "sure"
        },
        "description": "Duration (e.g. 30m, 2h, 1d, 7d)",
        "description_localizations": {
          "tr": "Rolün kalacağı süre (Örn: 30m, 2h, 1d, 7d)"
        },
        "required": true
      }
    ]
  },
  {
    "name": "emoji-steal",
    "description": "Başka bir sunucudaki özel emojiyi kopyalayıp bu sunucuya yükler",
    "options": [
      {
        "type": 3,
        "name": "emoji",
        "name_localizations": {
          "tr": "emoji"
        },
        "description": "The emoji to copy (<:name:id> or image/emoji URL)",
        "description_localizations": {
          "tr": "Kopyalanacak emoji (Örn: <:isim:12345...> veya resim/emoji bağlantısı)"
        },
        "required": true
      },
      {
        "type": 3,
        "name": "name",
        "name_localizations": {
          "tr": "isim"
        },
        "description": "New name for the emoji on this server (Optional)",
        "description_localizations": {
          "tr": "Sunucunuza kaydedilecek yeni emoji ismi (İsteğe bağlı)"
        },
        "required": false
      }
    ]
  },
  {
    "name": "server-counters",
    "description": "Kilitli ses kanallarında canlı sunucu istatistik sayaçları kurar veya kaldırır",
    "options": [
      {
        "type": 3,
        "choices": [
          {
            "name": "Sayaçları Kur (Oluştur)",
            "value": "setup"
          },
          {
            "name": "Sayaçları Kaldır (Temizle)",
            "value": "remove"
          }
        ],
        "name": "action",
        "name_localizations": {
          "tr": "islem"
        },
        "description": "Setup or remove server counters",
        "description_localizations": {
          "tr": "Sayaçları kur veya kaldır"
        },
        "required": true
      }
    ]
  }
] as const;
