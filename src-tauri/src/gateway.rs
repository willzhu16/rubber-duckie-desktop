use std::os::windows::{io::AsRawHandle, process::CommandExt};
use std::sync::Mutex;
use std::{
    io::{BufRead, BufReader, Write},
    path::Path,
    process::{Child, Command, Stdio},
    sync::mpsc,
    time::Duration,
};
use tauri::Manager;
use windows_sys::Win32::{
    Foundation::{CloseHandle, HANDLE},
    System::JobObjects::*,
};

pub fn monitor(app: tauri::AppHandle) {
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(1));
        let state = app.state::<Mutex<Option<Gateway>>>();
        let Ok(mut guard) = state.lock() else { return };
        let Some(gateway) = guard.as_mut() else {
            return;
        };
        if !matches!(gateway.child.try_wait(), Ok(None)) {
            drop(guard);
            app.exit(1);
            return;
        }
    });
}

pub struct Gateway {
    pub origin: String,
    child: Child,
    job: isize,
}

impl Drop for Gateway {
    fn drop(&mut self) {
        if let Some(input) = self.child.stdin.as_mut() {
            let _ = input.write_all(b"close\n");
            for _ in 0..20 {
                if !matches!(self.child.try_wait(), Ok(None)) {
                    break;
                }
                std::thread::sleep(Duration::from_millis(25));
            }
        }
        // Closing the non-inheritable job handle terminates the gateway and its engine descendants.
        unsafe {
            CloseHandle(self.job as HANDLE);
        }
        let _ = self.child.wait();
    }
}

pub fn start(root: &Path, settings: &Path) -> Result<Gateway, Box<dyn std::error::Error>> {
    let mut child = Command::new(root.join("node.exe"))
        .arg("desktop/tauri-gateway.cjs")
        .current_dir(root)
        .env("DUCKIE_SETTINGS_FILE", settings)
        .creation_flags(0x08000000)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit())
        .spawn()?;
    let job = match protect(&child) {
        Ok(job) => job,
        Err(error) => {
            let _ = child.kill();
            let _ = child.wait();
            return Err(error.into());
        }
    };
    let mut gateway = Gateway {
        origin: String::new(),
        child,
        job,
    };
    let output = gateway
        .child
        .stdout
        .take()
        .ok_or("Missing gateway output")?;
    let (sender, receiver) = mpsc::channel();
    std::thread::spawn(move || {
        let mut line = String::new();
        let result = BufReader::new(std::io::Read::take(output, 1024)).read_line(&mut line);
        let _ = sender.send(result.map(|_| line));
    });
    gateway
        .child
        .stdin
        .as_mut()
        .ok_or("Missing gateway input")?
        .write_all(b"start\n")?;
    let line = receiver.recv_timeout(Duration::from_secs(20))??;
    let response: serde_json::Value = serde_json::from_str(&line)?;
    let origin = response["origin"]
        .as_str()
        .ok_or("Missing gateway origin")?;
    let url: tauri::Url = origin.parse()?;
    if url.scheme() != "http"
        || url.host_str() != Some("127.0.0.1")
        || url.port().is_none()
        || url.path() != "/"
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err("Invalid gateway origin".into());
    }
    gateway.origin = origin.to_owned();
    Ok(gateway)
}

fn protect(child: &Child) -> std::io::Result<isize> {
    unsafe {
        let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        if job.is_null() {
            return Err(std::io::Error::last_os_error());
        }
        let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        if SetInformationJobObject(
            job,
            JobObjectExtendedLimitInformation,
            &limits as *const _ as *const _,
            std::mem::size_of_val(&limits) as u32,
        ) == 0
            || AssignProcessToJobObject(job, child.as_raw_handle() as HANDLE) == 0
        {
            let error = std::io::Error::last_os_error();
            CloseHandle(job);
            return Err(error);
        }
        Ok(job as isize)
    }
}
