# Øygarden IL resource tracker

A dependency-free Node app for tracking who is in possession of club cameras and
other shared resources.

## Run locally

```sh
npm start
```

The app is available at `http://localhost:3000`. The initial camera has the
direct link `http://localhost:3000/camera/camera`.

Set `ADMIN_KEY` to a secret before running in a shared environment:

```sh
ADMIN_KEY='<hemmelig noekkel>' npm start
```

The default development key is `change-me`. The admin page at `/admin` lets an
admin add or delete cameras and other resources. Each resource receives its own
direct link.

## Data and privacy

Resource status and possession history are persisted in
`data/resources.json`, so the public log is shared by everyone using the app.
The user's name, phone number and device ID are saved only in `localStorage`
on that device. The public possession log includes the name and phone number.

## Test

```sh
npm test
```
