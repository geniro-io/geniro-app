# A machine of your own, played by a container: Ubuntu with systemd and sshd,
# and the two agent CLIs a user would install on it. Geniro is NOT in here:
# remote-stand.mjs installs it from its archive, the way docs/own-server.md says.
FROM ubuntu:24.04
ENV container=docker
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      systemd systemd-sysv dbus openssh-server sudo git procps iproute2 curl ca-certificates sqlite3 nodejs npm \
  && rm -rf /var/lib/apt/lists/*
RUN npm install -g @anthropic-ai/claude-code @openai/codex && npm cache clean --force
RUN useradd -m -s /bin/bash -G sudo geniro \
  && echo 'geniro ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/geniro \
  && mkdir -p /opt/stand && rm -f /etc/ssh/ssh_host_*
COPY fake-model.mjs /opt/stand/fake-model.mjs
COPY --chmod=755 fake-gh.mjs /opt/stand/fake-gh.mjs
RUN ln -s /opt/stand/fake-gh.mjs /usr/local/bin/gh
COPY fake-model.service ssh-host-keys.service /etc/systemd/system/
RUN systemctl enable ssh fake-model ssh-host-keys \
  && systemctl disable ssh.socket \
  && systemctl mask systemd-udevd systemd-logind getty.target console-getty systemd-resolved || true
# What systemd takes for "shut down"; docker's own SIGTERM would only re-execute it.
STOPSIGNAL SIGRTMIN+3
CMD ["/sbin/init"]
