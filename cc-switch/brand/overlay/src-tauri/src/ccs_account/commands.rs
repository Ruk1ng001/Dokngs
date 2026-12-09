//! [ccs] new-api 账户体系命令层
//!
//! 暴露给前端的账户只读接口，全部委托 `ccs_account::services`（用 Rust 侧 http_client 直发，
//! 绕开 Tauri WebView 的 CORS）。

use super::services::{self as account, AccountProfileResult};

#[tauri::command]
pub async fn get_account_profile(
    base_url: String,
    api_key: String,
) -> Result<AccountProfileResult, String> {
    account::fetch_profile(&base_url, &api_key).await
}

#[tauri::command]
pub async fn get_account_models(
    base_url: String,
    api_key: String,
) -> Result<Vec<String>, String> {
    account::fetch_models(&base_url, &api_key).await
}
