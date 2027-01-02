# A machine of your own, played by a container: Ubuntu with systemd and sshd.
# Geniro is NOT in here: its own installer puts it there.

# As a server comes from whoever rents it out: none of what Geniro needs, and root.
FROM ubuntu:24.04 AS bare
ENV container=docker
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      systemd systemd-sysv dbus openssh-server sudo iproute2 curl ca-certificates \
  && rm -rf /var/lib/apt/lists/* && rm -f /etc/ssh/ssh_host_*
COPY ssh-host-keys.service /etc/systemd/system/
RUN systemctl enable ssh ssh-host-keys \
  && systemctl disable ssh.socket \
  && systemctl mask systemd-udevd systemd-logind getty.target console-getty systemd-resolved || true
# What systemd takes for "shut down"; docker's own SIGTERM would only re-execute it.
STOPSIGNAL SIGRTMIN+3
CMD ["/sbin/init"]

# With a user for the agents and the two agent CLIs a user would install.
FROM bare AS full
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      git procps sqlite3 nodejs npm \
  && rm -rf /var/lib/apt/lists/*
RUN npm install -g @anthropic-ai/claude-code @openai/codex && npm cache clean --force
RUN useradd -m -s /bin/bash -G sudo geniro \
  && echo 'geniro ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/geniro \
  && mkdir -p /opt/stand
COPY fake-model.mjs /opt/stand/fake-model.mjs
COPY --chmod=755 fake-gh.mjs /opt/stand/fake-gh.mjs
RUN ln -s /opt/stand/fake-gh.mjs /usr/local/bin/gh
COPY fake-model.service /etc/systemd/system/
RUN systemctl enable fake-model
