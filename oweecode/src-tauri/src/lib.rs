// Entry point: declares every feature module and wires their commands into
// the Tauri app. Each module owns one area of functionality end to end
// (types, state, and commands) — see that module's file for details:
//
//   util           shared helpers (login-shell PATH, epoch formatting, base64)
//   db             SQL connections, queries, ER diagram, SQL export/import
//   redis_db       Redis browser
//   pty            terminal tabs (real OS pseudo-terminals)
//   filesystem     local file explorer operations
//   ai             AI chat backend (Claude/OpenAI/Gemini/Ollama/etc.)
//   remote         FTP/SFTP browsing and transfers
//   git            git integration (shells out to the `git` binary)
//   containers     Podman/Docker container & image management
//   linting        quick syntax linting via each language's own toolchain
//   http_client     generic HTTP request panel
//   lsp            Language Server Protocol bridge (IntelliSense)
//   tools          tool installer (Preferences) and project import graph (Flows)
//   agent          local AI agent: project-confined fs/shell tools, Ollama
//                  tool-calling chat and model install/pull

mod agent;
mod ai;
mod containers;
mod db;
mod devserver;
mod filesystem;
mod git;
mod http_client;
mod linting;
mod lsp;
mod oweeme;
mod pty;
mod redis_db;
mod remote;
mod secrets;
mod tools;
mod codegraph;
mod scaffold;
mod util;

use agent::*;
use ai::*;
use containers::*;
use db::*;
use devserver::*;
use filesystem::*;
use git::*;
use http_client::*;
use linting::*;
use lsp::*;
use oweeme::*;
use pty::*;
use redis_db::*;
use remote::*;
use secrets::*;
use tools::*;

// Running via `npm run tauri dev` attaches this process to the terminal's
// controlling tty and foreground process group — so an accidental Ctrl+Z (or
// any other trigger of SIGTSTP/SIGTTIN/SIGTTOU) in that terminal suspends the
// whole GUI app at the OS level: not a hang, but literally paused and
// unscheduled, which looks identical to a freeze and can't be dismissed from
// the window itself. A packaged/production build normally has no controlling
// terminal at all, so this can't happen there — but ignoring these signals
// here removes the failure mode in dev too, at zero cost (SIGSTOP still works
// for anyone deliberately pausing the process; only the terminal-triggered
// variants are affected).
#[cfg(unix)]
fn ignore_terminal_stop_signals() {
    unsafe {
        libc::signal(libc::SIGTSTP, libc::SIG_IGN);
        libc::signal(libc::SIGTTIN, libc::SIG_IGN);
        libc::signal(libc::SIGTTOU, libc::SIG_IGN);
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(unix)]
    ignore_terminal_stop_signals();

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .invoke_handler(tauri::generate_handler![
            open_file,
            save_file,
            list_dir,
            get_home_dir,
            path_join,
            create_file,
            write_config_file,
            create_dir_cmd,
            delete_entry,
            rename_entry,
            read_image_base64,
            call_ai,
            list_ollama_models,
            list_openrouter_free_models,
            pty_create,
            pty_write,
            pty_resize,
            pty_kill,
            move_to_trash,
            search_in_files,
            open_in_file_manager,
            db_connect,
            db_create_database,
            db_disconnect,
            db_list_tables,
            db_query,
            db_execute,
            db_describe_table,
            db_export,
            db_import,
            db_get_er_schema,
            db_add_relationship,
            db_drop_relationship,
            hash_value,
            redis_connect,
            redis_disconnect,
            redis_scan_keys,
            redis_db_size,
            redis_get_value,
            redis_set_string,
            redis_delete_key,
            redis_rename_key,
            redis_set_ttl,
            redis_hash_set,
            redis_hash_del,
            redis_list_push,
            redis_list_set,
            redis_list_remove_index,
            redis_set_add,
            redis_set_remove,
            redis_zset_add,
            redis_zset_remove,
            redis_create_key,
            remote_connect,
            remote_disconnect,
            remote_list_dir,
            remote_read_file,
            remote_write_file,
            remote_download_file,
            remote_upload_file,
            remote_delete,
            remote_mkdir,
            remote_rename,
            git_status,
            git_diff,
            git_stage,
            git_unstage,
            git_discard,
            git_clean_untracked,
            git_commit,
            git_push,
            git_pull,
            git_fetch,
            git_branches,
            git_checkout_branch,
            git_create_branch,
            git_log,
            git_remote_url,
            git_init,
            git_config_get,
            git_config_set,
            container_runtime,
            podman_check_installed,
            container_list,
            container_list_for_project,
            compose_action,
            container_start,
            container_stop,
            container_restart,
            container_remove,
            container_prune,
            container_export,
            container_logs,
            container_create,
            container_update,
            container_inspect,
            image_list,
            image_pull,
            network_ensure,
            pod_list,
            pod_list_for_project,
            pod_create,
            pod_start,
            pod_stop,
            pod_remove,
            pod_prune,
            pod_export,
            pod_import,
            lint_file,
            http_request,
            lsp_start,
            lsp_complete,
            lsp_signature_help,
            lsp_diagnostics,
            lsp_notify_open,
            lsp_stop,
            agent_read_file,
            agent_write_file,
            agent_list_dir,
            agent_create_dir,
            agent_search,
            agent_run_command,
            ollama_check_installed,
            lsp_check_installed,
            install_dev_tool,
            secret_set,
            oweeme_connect,
            oweeme_disconnect,
            oweeme_has_token,
            oweeme_rooms,
            oweeme_messages,
            oweeme_send,
            oweeme_create_room,
            oweeme_boards,
            oweeme_kanban,
            oweeme_move_task,
            oweeme_create_task,
            oweeme_comments,
            oweeme_add_comment,
            oweeme_lan_ip,
            secret_get,
            secret_delete,
            scan_project_graph,
            codegraph::scan_code_graph,
            codegraph::code_graph_search,
            codegraph::code_graph_around,
            codegraph::code_graph_entry,
            flow_run_command,
            detect_mobile_project,
            project_doctor,
            scaffold::detect_toolchains,
            scaffold::scaffold_project,
            scaffold::container_tools,
            scaffold::podman_socket_ensure,
            scaffold::container_image_tags,
            list_listening_ports,
            detect_dev_servers,
            static_server_start,
            static_server_stop,
            static_server_ports,
            project_fingerprint,
            ollama_pull_model,
            agent_ollama_chat,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
