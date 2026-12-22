use serde::Serialize;
use std::sync::{Mutex, OnceLock};
use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System, get_current_pid};

static PROCESS_SYSTEM: OnceLock<Mutex<System>> = OnceLock::new();

#[derive(Serialize)]
pub struct ProcessMem {
    /// 本体プロセス＋子プロセスの合計 RSS（バイト）
    total_bytes: u64,
    /// 本体だけ
    main_bytes: u64,
    /// 子プロセス（レンダラー等）だけ
    children_bytes: u64,
}

#[tauri::command]
pub async fn get_process_memory() -> ProcessMem {
    // sysinfo の収集はブロッキングになるため、ワーカースレッドへ退避
    match tauri::async_runtime::spawn_blocking(|| {
        let pid = match get_current_pid() {
            Ok(p) => p,
            Err(_) => {
                return ProcessMem {
                    total_bytes: 0,
                    main_bytes: 0,
                    children_bytes: 0,
                };
            }
        };

        let sys_mutex = PROCESS_SYSTEM.get_or_init(|| Mutex::new(System::new()));
        let Ok(mut sys) = sys_mutex.lock() else {
            return ProcessMem {
                total_bytes: 0,
                main_bytes: 0,
                children_bytes: 0,
            };
        };

        // 毎回 System::new_all() を構築せず、必要なメモリ情報のみ軽量リフレッシュする
        sys.refresh_processes_specifics(
            ProcessesToUpdate::All,
            true,
            ProcessRefreshKind::nothing().with_memory(),
        );

        let mut main = 0;
        let mut children = 0;
        for proc in sys.processes().values() {
            if proc.pid() == pid {
                main = proc.memory();
            } else {
                // 直上の親が自分なら子孫として集計（循環参照防止のため深さ上限を設ける）
                let mut parent = proc.parent();
                let mut depth = 0u8;
                while let Some(p) = parent {
                    if p == pid {
                        children += proc.memory();
                        break;
                    }
                    depth += 1;
                    if depth >= 64 {
                        break;
                    }
                    let next = sys.process(p).and_then(|pp| pp.parent());
                    if next == Some(p) || next == Some(proc.pid()) {
                        break;
                    }
                    parent = next;
                }
            }
        }

        ProcessMem {
            total_bytes: main + children,
            main_bytes: main,
            children_bytes: children,
        }
    })
    .await
    {
        Ok(mem) => mem,
        Err(_) => ProcessMem {
            total_bytes: 0,
            main_bytes: 0,
            children_bytes: 0,
        },
    }
}
